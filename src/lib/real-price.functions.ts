import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LAWD_CODES } from "./lawd-codes.server";
import { recentMonths, TradeApiError, type Trade } from "./real-price";
import { filterComplexTradesEnhanced, pickRecentTradeEnhanced, resolveLawdCodes } from "./real-price-matcher";
import { fetchMonthTrades } from "./real-price.server";

// 속도 최적화: 호출당 8개 지역 처리 + 국토부 API 동시성 5 워커 풀 + 429 자동 백오프 재시도
const DISTRICTS_PER_CALL = 8;
const API_CONCURRENCY = 5;
const API_JITTER_MS = 80;
const PAGE = 1000;

export interface RecentPriceStep {
  error: string | null;
  done: boolean;
  nextCursor: number;
  totalDistricts: number;
  updated: number;
  noTrade: number;
  unknownAddresses: string[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchMonthTradesWithRetry(
  serviceKey: string,
  code: string,
  ym: string,
  maxRetries = 3,
): Promise<Trade[]> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (attempt > 0) await sleep(1200 * attempt);
      return await fetchMonthTrades(serviceKey, code, ym);
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("429") || msg.includes("요청제한") || msg.includes("TOO_MANY")) {
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

export const updateRecentPrices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ cursor: z.number().int().min(0), forceFull: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }): Promise<RecentPriceStep> => {
    const step: RecentPriceStep = {
      error: null,
      done: false,
      nextCursor: data.cursor,
      totalDistricts: 0,
      updated: 0,
      noTrade: 0,
      unknownAddresses: [],
    };
    const { supabase, userId } = context;

    const role = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
    if (role.error || role.data !== true) return { ...step, error: "관리자만 실행할 수 있습니다." };

    const serviceKey = process.env["DATA_GO_KR_SERVICE_KEY"];
    if (!serviceKey) return { ...step, error: "국토교통부 인증키가 저장되어 있지 않습니다." };

    const districts = new Map<string, { id: string; name: string; address: string }[]>();
    for (let from = 0; ; from += PAGE) {
      const { data: rows, error } = await supabase
        .from("apartments")
        .select("id, name, address")
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) return { ...step, error: "아파트 목록을 읽지 못했습니다." };
      for (const a of rows) {
        const codesForApt = resolveLawdCodes(a.address, LAWD_CODES);
        if (codesForApt.length === 0) {
          if (data.cursor === 0 && step.unknownAddresses.length < 30) {
            step.unknownAddresses.push(`${a.name} (${a.address})`);
          }
          continue;
        }
        for (const code of codesForApt) {
          const list = districts.get(code) ?? [];
          list.push({ id: a.id, name: a.name, address: a.address });
          districts.set(code, list);
        }
      }
      if (rows.length < PAGE) break;
    }

    const codes = [...districts.keys()].sort();
    step.totalDistricts = codes.length;
    const fullYearMonths = recentMonths(new Date(), 12);
    const targetCodes = codes.slice(data.cursor, data.cursor + DISTRICTS_PER_CALL);

    if (targetCodes.length === 0) {
      step.done = true;
      return step;
    }

    // 증분 업데이트 기준월 조회: 대상 지역 단지들의 holdings + apartment_trades 최신 거래월을 병렬 조회
    const targetAptIds = targetCodes.flatMap((c) => (districts.get(c) ?? []).map((a) => a.id));
    const aptIdToCode = new Map<string, string>();
    for (const c of targetCodes) {
      for (const a of districts.get(c) ?? []) aptIdToCode.set(a.id, c);
    }

    const latestYmByCode = new Map<string, string>();
    const codesWithMissingPrice = new Set<string>();
    const aptsWithRecentPrice = new Set<string>();

    if (targetAptIds.length > 0 && !data.forceFull) {
      // 1) holdings에서 이미 유효한 recent_price가 있는 단지 파악
      for (let i = 0; i < targetAptIds.length; i += 200) {
        const slice = targetAptIds.slice(i, i + 200);
        const { data: hRows } = await supabase
          .from("holdings")
          .select("apartment_id, recent_price")
          .in("apartment_id", slice)
          .not("recent_price", "is", null);
        if (hRows) {
          for (const hr of hRows) {
            if (Number(hr.recent_price) > 0) aptsWithRecentPrice.add(hr.apartment_id);
          }
        }
      }
      // 지역 내 '실거래 없음'(recent_price IS NULL) 단지가 1곳이라도 있으면 12개월 전체 재조회
      for (const c of targetCodes) {
        const aptsInCode = districts.get(c) ?? [];
        if (aptsInCode.some((a) => !aptsWithRecentPrice.has(a.id))) {
          codesWithMissingPrice.add(c);
        }
      }

      const { data: latestRows } = await supabase
        .from("apartment_trades")
        .select("apartment_id, deal_date")
        .in("apartment_id", targetAptIds)
        .order("deal_date", { ascending: false })
        .limit(500);
      if (latestRows) {
        for (const r of latestRows) {
          const c = aptIdToCode.get(r.apartment_id);
          if (!c || !r.deal_date) continue;
          const ym = String(r.deal_date).replace(/-/g, "").slice(0, 6);
          const prev = latestYmByCode.get(c);
          if (!prev || ym > prev) latestYmByCode.set(c, ym);
        }
      }
    }

    // 요청 작업 목록 생성:
    // - forceFull이거나 지역 내 '실거래 없음' 단지가 하나라도 있으면 12개월 전체 조회
    // - 모든 단지에 이미 실거래가가 채워진 지역만 증분(마지막 거래월~현재월) 조회
    const tasks: { code: string; ym: string }[] = [];
    for (const code of targetCodes) {
      const needsFull = Boolean(data.forceFull) || codesWithMissingPrice.has(code);
      const lastYm = needsFull ? undefined : latestYmByCode.get(code);
      const months = lastYm
        ? fullYearMonths.filter((ym, idx) => idx < 2 || ym >= lastYm)
        : fullYearMonths;
      for (const ym of months) {
        tasks.push({ code, ym });
      }
    }

    // 동시성 5 워커 풀로 국토부 API 병렬 호출 (기존 직렬 대비 5~8배 속도 향상)
    const tradesByCode = new Map<string, Trade[]>();
    const failedCodes = new Set<string>();
    let firstError: string | null = null;
    let taskIdx = 0;

    async function apiWorker() {
      while (taskIdx < tasks.length) {
        const cur = taskIdx++;
        const task = tasks[cur];
        if (!task || failedCodes.has(task.code)) continue;
        try {
          if (cur >= API_CONCURRENCY) await sleep(API_JITTER_MS);
          const list = await fetchMonthTradesWithRetry(serviceKey!, task.code, task.ym);
          const existing = tradesByCode.get(task.code) ?? [];
          existing.push(...list);
          tradesByCode.set(task.code, existing);
        } catch (e) {
          failedCodes.add(task.code);
          const reason = e instanceof TradeApiError ? e.message : "연결하지 못했습니다";
          if (!(e instanceof TradeApiError)) console.error("[real-price] fetch failed", e);
          if (!firstError) {
            firstError = `국토교통부 실거래가 자료를 불러오지 못했습니다: ${reason}`;
          }
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(API_CONCURRENCY, Math.max(tasks.length, 1)) }, () => apiWorker()),
    );

    const succeededCodes = new Set(targetCodes.filter((c) => !failedCodes.has(c)));
    if (succeededCodes.size === 0) {
      return {
        ...step,
        error: firstError ?? "국토교통부 실거래가 자료를 불러오지 못했습니다.",
      };
    }

    const activeApts = targetCodes
      .filter((c) => succeededCodes.has(c))
      .flatMap((c) => districts.get(c) ?? []);
    const aptNames = new Map<string, string>();
    const aptAddresses = new Map<string, string>();
    for (const a of activeApts) {
      aptNames.set(a.id, a.name);
      aptAddresses.set(a.id, a.address);
    }

    // 1) 성공한 지역의 거래를 apartment_trades에 누적 저장
    const newTradeRows: {
      apartment_id: string;
      deal_date: string;
      area: number;
      price: number;
      floor: number | null;
    }[] = [];

    for (const apt of activeApts) {
      const code = aptIdToCode.get(apt.id) ?? "";
      const trades = tradesByCode.get(code) ?? [];
      const complexTrades = filterComplexTradesEnhanced(trades, apt.name, apt.address);
      for (const t of complexTrades) {
        newTradeRows.push({
          apartment_id: apt.id,
          deal_date: t.date,
          area: t.area,
          price: t.price,
          floor: t.floor ?? null,
        });
      }
    }

    if (newTradeRows.length > 0) {
      const dedupTrades = new Map<string, (typeof newTradeRows)[number]>();
      for (const tr of newTradeRows) {
        dedupTrades.set(`${tr.apartment_id}|${tr.deal_date}|${tr.area}|${tr.price}|${tr.floor ?? ""}`, tr);
      }
      const uniqueTrades = [...dedupTrades.values()];
      for (let i = 0; i < uniqueTrades.length; i += 500) {
        const slice = uniqueTrades.slice(i, i + 500);
        await supabase
          .from("apartment_trades")
          .upsert(slice, { onConflict: "apartment_id,deal_date,area,price,floor", ignoreDuplicates: true });
      }
      // 변동된 단지의 20년 차트 캐시를 10개씩 병렬 증분 갱신
      const touchedAptIds = [...new Set(uniqueTrades.map((t) => t.apartment_id))];
      const RPC_BATCH = 10;
      for (let i = 0; i < touchedAptIds.length; i += RPC_BATCH) {
        const slice = touchedAptIds.slice(i, i + RPC_BATCH);
        await Promise.all(
          slice.map(async (aptId) => {
            try {
              await (
                supabase as unknown as {
                  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<unknown>;
                }
              ).rpc("refresh_apartment_chart_cache", { target_apt_id: aptId });
            } catch {
              // ignore cache refresh error
            }
          }),
        );
      }
    }

    // 2) holdings 최신 내역 갱신
    const aptIds = activeApts.map((a) => a.id);
    const allHoldings: {
      id: string;
      member_id: string;
      apartment_id: string;
      area: number;
      date: string;
      recent_price: number | null;
      recent_deal_date: string | null;
    }[] = [];

    for (let i = 0; i < aptIds.length; i += 200) {
      const slice = aptIds.slice(i, i + 200);
      const { data: holdings, error } = await supabase
        .from("holdings")
        .select("id, member_id, apartment_id, area, date, recent_price, recent_deal_date")
        .in("apartment_id", slice);
      if (error) return { ...step, error: "보유·매도 내역을 읽지 못했습니다." };
      if (holdings) allHoldings.push(...holdings);
    }

    const latestByMemberApt = new Map<string, (typeof allHoldings)[number]>();
    for (const h of allHoldings) {
      const key = `${h.member_id} ${h.apartment_id}`;
      const prev = latestByMemberApt.get(key);
      if (!prev || h.date > prev.date) {
        latestByMemberApt.set(key, h);
      }
    }

    const matchCache = new Map<string, { price: number | null; date: string | null }>();
    const updates: { id: string; recent_price: number | null; recent_deal_date: string | null }[] = [];

    for (const h of latestByMemberApt.values()) {
      const cacheKey = `${h.apartment_id}:${h.area}`;
      let matched = matchCache.get(cacheKey);
      if (!matched) {
        const code = aptIdToCode.get(h.apartment_id) ?? "";
        const trades = tradesByCode.get(code) ?? [];
        const trade = pickRecentTradeEnhanced(
          trades,
          aptNames.get(h.apartment_id) ?? "",
          Number(h.area),
          aptAddresses.get(h.apartment_id),
        );
        matched = { price: trade?.price ?? null, date: trade?.date ?? null };
        matchCache.set(cacheKey, matched);
      }

      if (matched.price !== null) step.updated += 1;
      else step.noTrade += 1;

      // 최근 1년 API에서 거래가 없더라도 기존에 저장된 유효 실거래가를 null로 덮어쓰지 않습니다.
      if (matched.price === null) continue;
      const isNewer =
        !h.recent_deal_date ||
        (matched.date !== null && matched.date >= h.recent_deal_date);
      const same =
        (h.recent_price === null ? null : Number(h.recent_price)) === matched.price &&
        h.recent_deal_date === matched.date;
      if (isNewer && !same) {
        updates.push({ id: h.id, recent_price: matched.price, recent_deal_date: matched.date });
      }
    }

    const UPDATE_BATCH = 50;
    for (let i = 0; i < updates.length; i += UPDATE_BATCH) {
      const slice = updates.slice(i, i + UPDATE_BATCH);
      const results = await Promise.all(
        slice.map((u) =>
          supabase
            .from("holdings")
            .update({ recent_price: u.recent_price, recent_deal_date: u.recent_deal_date })
            .eq("id", u.id),
        ),
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) return { ...step, error: "실거래가를 저장하지 못했습니다." };
    }

    step.nextCursor = Math.min(data.cursor + DISTRICTS_PER_CALL, codes.length);
    step.done = step.nextCursor >= codes.length;
    return step;
  });
