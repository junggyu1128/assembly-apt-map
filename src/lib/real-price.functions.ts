import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LAWD_CODES } from "./lawd-codes.server";
import { lawdCode, pickRecentTrade, recentMonths, TradeApiError } from "./real-price";
import { fetchMonthTrades } from "./real-price.server";

/** 한 번 호출에 병렬로 처리하는 시·군·구 수 (3 -> 12로 4배 상향) */
const DISTRICTS_PER_CALL = 12;
const PAGE = 1000;

export interface RecentPriceStep {
  error: string | null;
  done: boolean;
  nextCursor: number;
  totalDistricts: number;
  /** 실거래가를 찾아 저장한 내역 수 */
  updated: number;
  /** 최근 3개월 거래가 없어 비운 내역 수 */
  noTrade: number;
  /** 주소에서 시·군·구를 찾지 못한 아파트 (첫 호출에서만 채움) */
  unknownAddresses: string[];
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

    // 1. 아파트를 시·군·구 코드별로 묶습니다.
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
    const months = recentMonths(new Date());
    const targetCodes = codes.slice(data.cursor, data.cursor + DISTRICTS_PER_CALL);

    if (targetCodes.length === 0) {
      step.done = true;
      return step;
    }

    // 2. 최대 12개 시·군·구의 최근 3개월 실거래가를 동시에 병렬 조회합니다.
    const districtTradesResults = await Promise.all(
      targetCodes.map(async (code) => {
        try {
          const trades = (await Promise.all(months.map((ym) => fetchMonthTrades(serviceKey, code, ym)))).flat();
          return { code, trades, error: null as string | null };
        } catch (e) {
          const reason = e instanceof TradeApiError ? e.message : "연결하지 못했습니다";
          if (!(e instanceof TradeApiError)) console.error("[real-price] fetch failed", e);
          return { code, trades: [], error: `국토교통부 실거래가 자료를 불러오지 못했습니다: ${reason}` };
        }
      }),
    );

    const firstErr = districtTradesResults.find((r) => r.error !== null);
    if (firstErr && firstErr.error) {
      return { ...step, error: firstErr.error };
    }

    // 3. 조회된 모든 아파트의 보유/매도 내역을 한 번에 읽어 최신 기준일 내역만 갱신합니다.
    const allApts = targetCodes.flatMap((c) => districts.get(c) ?? []);
    const aptToCode = new Map<string, string>();
    const aptNames = new Map<string, string>();
    const aptAddresses = new Map<string, string>();
    for (const c of targetCodes) {
      for (const a of districts.get(c) ?? []) {
        aptToCode.set(a.id, c);
        aptNames.set(a.id, a.name);
        aptAddresses.set(a.id, a.address);
      }
    }

    const tradesByCode = new Map(districtTradesResults.map((r) => [r.code, r.trades]));
    const aptIds = allApts.map((a) => a.id);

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

    // 동일 의원 + 동일 아파트는 가장 최근 기준일 1건만 실거래가를 매칭하면 됩니다 (과거 연도 중복 행 스킵).
    const latestByMemberApt = new Map<string, (typeof allHoldings)[number]>();
    for (const h of allHoldings) {
      const key = `${h.member_id} ${h.apartment_id}`;
      const prev = latestByMemberApt.get(key);
      if (!prev || h.date > prev.date) {
        latestByMemberApt.set(key, h);
      }
    }

    // 같은 (아파트 + 면적) 조합은 1번만 계산해 캐싱합니다.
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

    // 4. 변경된 행만 30건씩 병렬 업데이트합니다.
    const UPDATE_BATCH = 30;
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
