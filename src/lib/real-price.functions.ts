import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LAWD_CODES } from "./lawd-codes.server";
import { lawdCode, pickRecentTrade, recentMonths, TradeApiError } from "./real-price";
import { fetchMonthTrades } from "./real-price.server";

/** 한 번 호출에 처리하는 시·군·구 수. 호출이 길어지지 않도록 나눠서 처리합니다. */
const DISTRICTS_PER_CALL = 3;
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

    // 아파트를 시·군·구 코드별로 묶습니다.
    const districts = new Map<string, { id: string; name: string }[]>();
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
        list.push({ id: a.id, name: a.name });
        districts.set(code, list);
      }
      if (rows.length < PAGE) break;
    }

    const codes = [...districts.keys()].sort();
    step.totalDistricts = codes.length;
    const months = recentMonths(new Date());

    for (const code of codes.slice(data.cursor, data.cursor + DISTRICTS_PER_CALL)) {
      let trades;
      try {
        trades = (await Promise.all(months.map((ym) => fetchMonthTrades(serviceKey, code, ym)))).flat();
      } catch (e) {
        const reason = e instanceof TradeApiError ? e.message : "연결하지 못했습니다";
        if (!(e instanceof TradeApiError)) console.error("[real-price] fetch failed", e);
        return { ...step, error: `국토교통부 실거래가 자료를 불러오지 못했습니다: ${reason}` };
      }

      const apartments = districts.get(code) ?? [];
      const names = new Map(apartments.map((a) => [a.id, a.name]));
      const { data: holdings, error } = await supabase
        .from("holdings")
        .select("id, apartment_id, area, recent_price, recent_deal_date")
        .in("apartment_id", [...names.keys()]);
      if (error) return { ...step, error: "보유·매도 내역을 읽지 못했습니다." };

      for (const h of holdings) {
        const trade = pickRecentTrade(trades, names.get(h.apartment_id) ?? "", Number(h.area));
        const price = trade?.price ?? null;
        const date = trade?.date ?? null;
        const same = (h.recent_price === null ? null : Number(h.recent_price)) === price && h.recent_deal_date === date;
        if (!same) {
          const saved = await supabase
            .from("holdings")
            .update({ recent_price: price, recent_deal_date: date })
            .eq("id", h.id);
          if (saved.error) return { ...step, error: "실거래가를 저장하지 못했습니다." };
        }
        if (trade) step.updated += 1;
        else step.noTrade += 1;
      }
      step.nextCursor += 1;
    }

    step.done = step.nextCursor >= codes.length;
    return step;
  });
