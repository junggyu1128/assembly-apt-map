import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LAWD_CODES } from "./lawd-codes.server";
import { filterComplexTrades, lawdCode, pickRecentTrade, recentMonths, TradeApiError, type Trade } from "./real-price";
import { fetchMonthTrades } from "./real-price.server";

// 429 방어: 호출당 3개 지역만 처리하고, 월별 조회는 동시성 1 + 350ms 간격으로 직렬화
const DISTRICTS_PER_CALL = 3;
const MONTH_STAGGER_MS = 350;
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

export const updateRecentPrices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ cursor: z.number().int().min(0) }).parse(d))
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
        const code = lawdCode(a.address, LAWD_CODES);
        if (!code) {
          if (data.cursor === 0 && step.unknownAddresses.length < 30) {
            step.unknownAddresses.push(`${a.name} (${a.address})`);
          }
          continue;
        }
        const list = districts.get(code) ?? [];
        list.push({ id: a.id, name: a.name, address: a.address });
        districts.set(code, list);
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

    // 증분 업데이트: 각 시·군·구 단지들의 DB 내 가장 최근 거래월(YYYYMM)을 조회해
    // 이미 수집된 과거 월은 건너뛰고 마지막 업데이트 월 ~ 현재 월까지만 빠르게 조회합니다.
    const targetAptIds = targetCodes.flatMap((c) => (districts.get(c) ?? []).map((a) => a.id));
    const latestYmByCode = new Map<string, string>();
    if (targetAptIds.length > 0) {
      const aptIdToCode = new Map<string, string>();
      for (const c of targetCodes) {
        for (const a of districts.get(c) ?? []) aptIdToCode.set(a.id, c);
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

    const districtTradesResults: { code: string; trades: Trade[]; error: string | null }[] = [];
    for (const code of targetCodes) {
      const lastYm = latestYmByCode.get(code);
      // 이미 최근 데이터가 있으면 마지막 거래월~현재월만(최소 2개월, 최대 12개월), 없으면 1년(12개월) 전체 조회
      const months = lastYm
        ? fullYearMonths.filter((ym, idx) => idx < 2 || ym >= lastYm)
        : fullYearMonths;
      try {
        const trades: Trade[] = [];
        for (let i = 0; i < months.length; i++) {
          const ym = months[i]!;
          if (i > 0) await sleep(MONTH_STAGGER_MS);
          const monthTrades = await fetchMonthTrades(serviceKey, code, ym);
          trades.push(...monthTrades);
        }
        districtTradesResults.push({ code, trades, error: null });
      } catch (e) {
        const reason = e instanceof TradeApiError ? e.message : "연결하지 못했습니다";
        if (!(e instanceof TradeApiError)) console.error("[real-price] fetch failed", e);
        districtTradesResults.push({
          code,
          trades: [],
          error: `국토교통부 실거래가 자료를 불러오지 못했습니다: ${reason}`,
        });
      }
    }

    const succeededCodes = new Set(
      districtTradesResults.filter((r) => r.error === null).map((r) => r.code),
    );
    if (succeededCodes.size === 0) {
      return {
        ...step,
        error: districtTradesResults[0]?.error ?? "국토교통부 실거래가 자료를 불러오지 못했습니다.",
      };
    }

    const activeApts = targetCodes
      .filter((c) => succeededCodes.has(c))
      .flatMap((c) => districts.get(c) ?? []);
    const aptToCode = new Map<string, string>();
    const aptNames = new Map<string, string>();
    const aptAddresses = new Map<string, string>();
    for (const c of succeededCodes) {
      for (const a of districts.get(c) ?? []) {
        aptToCode.set(a.id, c);
        aptNames.set(a.id, a.name);
        aptAddresses.set(a.id, a.address);
      }
    }

    const tradesByCode = new Map(districtTradesResults.map((r) => [r.code, r.trades]));

    // 1) 성공한 지역의 최근 3개월 거래를 apartment_trades에 누적 저장
    const newTradeRows: {
      apartment_id: string;
      deal_date: string;
      area: number;
      price: number;
      floor: number | null;
    }[] = [];

    for (const apt of activeApts) {
      const code = aptToCode.get(apt.id) ?? "";
      const trades = tradesByCode.get(code) ?? [];
      const complexTrades = filterComplexTrades(trades, apt.name, apt.address);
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
      // 변동된 단지만 20년 차트 캐시를 증분 갱신
      const touchedAptIds = [...new Set(uniqueTrades.map((t) => t.apartment_id))];
      for (const aptId of touchedAptIds) {
        try {
          await (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<unknown> })
            .rpc("refresh_apartment_chart_cache", { target_apt_id: aptId });
        } catch {
          // ignore cache refresh error
        }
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
        const code = aptToCode.get(h.apartment_id) ?? "";
        const trades = tradesByCode.get(code) ?? [];
        const trade = pickRecentTrade(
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

      const same =
        (h.recent_price === null ? null : Number(h.recent_price)) === matched.price &&
        h.recent_deal_date === matched.date;
      if (!same) {
        updates.push({ id: h.id, recent_price: matched.price, recent_deal_date: matched.date });
      }
    }

    const UPDATE_BATCH = 20;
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
