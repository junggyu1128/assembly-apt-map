import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import type { Trade } from "./real-price";

export interface ApartmentTradeHistoryResult {
  trades: Trade[];
  yearsCovered: number;
  source: "summary" | "db";
  error: string | null;
}

const CACHE_TTL_MS = 1000 * 60 * 10;
const memoryCache = new Map<string, { expiresAt: number; result: ApartmentTradeHistoryResult }>();

function getPublicSupabase() {
  const url = process.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"];
  const key = process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) return null;
  return createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

/**
 * 선택한 아파트의 20년 실거래가 차트 데이터를 빠르게 조회합니다.
 * 1순위: 서버 메모리 캐시 (10분 TTL)
 * 2순위: 사전 집계된 월별 차트 테이블(`apartment_trade_monthly_summary`) 단일 쿼리
 * 3순위: 원본 `apartment_trades` 테이블 조회 (요약 테이블 미생성 시 자동 폴백)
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
    const cacheKey = `${data.apartmentId ?? ""}|${data.address.trim()}|${data.apartmentName.trim()}`;
    const cached = memoryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }

    const supabase = getPublicSupabase();
    if (!supabase) {
      return { trades: [], yearsCovered: 20, source: "db", error: null };
    }

    const targetAptIds: string[] = [];
    if (data.apartmentId) targetAptIds.push(data.apartmentId);

    const { data: sameAddrApts } = await supabase
      .from("apartments")
      .select("id, name")
      .eq("address", data.address.trim());

    if (sameAddrApts && sameAddrApts.length > 0) {
      const cleanTarget = data.apartmentName
        .replace(/\s*건\s*물\s*$/u, "")
        .replace(/아파트$/u, "")
        .replace(/\s+/g, "");
      for (const a of sameAddrApts) {
        const cleanCand = a.name
          .replace(/\s*건\s*물\s*$/u, "")
          .replace(/아파트$/u, "")
          .replace(/\s+/g, "");
        if (
          cleanCand === cleanTarget ||
          cleanCand.includes(cleanTarget) ||
          cleanTarget.includes(cleanCand)
        ) {
          if (!targetAptIds.includes(a.id)) targetAptIds.push(a.id);
        }
      }
    }

    if (targetAptIds.length === 0) {
      return { trades: [], yearsCovered: 20, source: "db", error: null };
    }

    // 1) 사전 집계된 월별 차트 테이블 우선 조회 (단일 쿼리, 매우 빠름)
    const summaryRes = await (supabase as unknown as {
      from: (t: string) => {
        select: (cols: string) => {
          in: (col: string, vals: string[]) => {
            order: (col: string, opts: { ascending: boolean }) => Promise<{
              data: { latest_date: string; area_group: number; avg_price: number; latest_price: number }[] | null;
              error: unknown;
            }>;
          };
        };
      };
    })
      .from("apartment_trade_monthly_summary")
      .select("latest_date, area_group, avg_price, latest_price")
      .in("apartment_id", targetAptIds)
      .order("deal_ym", { ascending: true });

    if (!summaryRes.error && summaryRes.data && summaryRes.data.length > 0) {
      const trades: Trade[] = summaryRes.data.map((r) => ({
        name: data.apartmentName,
        area: Number(r.area_group),
        price: Number(r.avg_price),
        date: r.latest_date,
        floor: null,
      }));
      const result: ApartmentTradeHistoryResult = {
        trades,
        yearsCovered: 20,
        source: "summary",
        error: null,
      };
      memoryCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, result });
      return result;
    }

    // 2) 요약 테이블이 아직 비어있거나 생성 전이면 원본 테이블에서 조회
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

    const result: ApartmentTradeHistoryResult = {
      trades: dbTrades,
      yearsCovered: 20,
      source: "db",
      error: null,
    };
    memoryCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, result });
    return result;
  });
