import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { LAWD_CODES } from "./lawd-codes.server";
import { filterComplexTrades, lawdCode, recentMonths, type Trade } from "./real-price";
import { fetchMonthTrades } from "./real-price.server";

export interface ApartmentTradeHistoryResult {
  trades: Trade[];
  yearsCovered: number;
  source: "db" | "api";
  error: string | null;
}

function getPublicSupabase() {
  const url = process.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"];
  const key = process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) return null;
  return createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

/**
 * 선택한 아파트의 실거래가 추이를 조회합니다.
 * 1순위: Supabase DB(`apartment_trades`)에 적재된 20년치 실거래 데이터를 0.1초 만에 즉시 반환
 * 2순위: DB에 아직 적재되지 않은 신규 단지의 경우 국토교통부 API에서 최근 3년치를 안전하게 조회
 */
export const fetchApartmentTradeHistory = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z
      .object({
        apartmentId: z.string().optional(),
        apartmentName: z.string().min(1).max(100),
        address: z.string().min(1).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<ApartmentTradeHistoryResult> => {
    const supabase = getPublicSupabase();

    // 1. Supabase DB(`apartment_trades`) 우선 조회
    if (supabase) {
      let targetAptIds: string[] = [];
      if (data.apartmentId) {
        targetAptIds.push(data.apartmentId);
      }
      // 동일 주소 내 병합된 아파트 ID들도 함께 조회
      const { data: sameAddrApts } = await supabase
        .from("apartments")
        .select("id, name")
        .eq("address", data.address.trim());

      if (sameAddrApts && sameAddrApts.length > 0) {
        const cleanTarget = data.apartmentName.replace(/\s*건\s*물\s*$/u, "").replace(/아파트$/u, "").replace(/\s+/g, "");
        for (const a of sameAddrApts) {
          const cleanCand = a.name.replace(/\s*건\s*물\s*$/u, "").replace(/아파트$/u, "").replace(/\s+/g, "");
          if (cleanCand === cleanTarget || cleanCand.includes(cleanTarget) || cleanTarget.includes(cleanCand)) {
            if (!targetAptIds.includes(a.id)) targetAptIds.push(a.id);
          }
        }
      }

      if (targetAptIds.length > 0) {
        const dbTrades: Trade[] = [];
        const PAGE = 1000;
        for (let from = 0; ; from += PAGE) {
          const { data: rows, error } = await supabase
            .from("apartment_trades")
            .select("deal_date, area, price, floor")
            .in("apartment_id", targetAptIds)
            .order("deal_date", { ascending: true })
            .range(from, from + PAGE - 1);

          if (error || !rows) break;
          for (const r of rows) {
            dbTrades.push({
              name: data.apartmentName,
              area: Number(r.area),
              price: Number(r.price),
              date: r.deal_date,
              floor: r.floor,
            });
          }
          if (rows.length < PAGE) break;
        }

        if (dbTrades.length > 0) {
          return { trades: dbTrades, yearsCovered: 20, source: "db", error: null };
        }
      }
    }

    // 2. DB에 적재된 데이터가 아직 없는 신규 단지만 국토교통부 API 폴백 (타임아웃 방어를 위해 최근 36개월)
    const serviceKey = process.env["DATA_GO_KR_SERVICE_KEY"];
    const code = lawdCode(data.address, LAWD_CODES);
    if (!serviceKey || !code) {
      return { trades: [], yearsCovered: 20, source: "db", error: null };
    }

    const months = recentMonths(new Date(), 36);
    const matchedAll: Trade[] = [];
    const CONCURRENCY = 12;
    let cursor = 0;

    async function worker() {
      while (cursor < months.length) {
        const idx = cursor++;
        const ym = months[idx];
        if (!ym) break;
        const list = await fetchMonthTrades(serviceKey!, code!, ym).catch(() => [] as Trade[]);
        if (list.length > 0) {
          matchedAll.push(...filterComplexTrades(list, data.apartmentName, data.address));
        }
      }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    const sorted = matchedAll.sort((a, b) => a.date.localeCompare(b.date));
    return { trades: sorted, yearsCovered: 3, source: "api", error: null };
  });
