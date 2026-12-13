import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { LAWD_CODES } from "./lawd-codes.server";
import { filterComplexTrades, lawdCode, recentMonths, type Trade } from "./real-price";
import { fetchMonthTrades } from "./real-price.server";

export interface ApartmentTradeHistoryResult {
  trades: Trade[];
  yearsCovered: number;
  error: string | null;
}

const historyCache = new Map<string, { trades: Trade[]; expiresAt: number }>();
const CACHE_TTL_MS = 1000 * 60 * 60 * 6;

const districtMonthCache = new Map<string, { trades: Trade[]; expiresAt: number }>();

async function getMonthTradesCached(serviceKey: string, code: string, ym: string): Promise<Trade[]> {
  const key = `${code}:${ym}`;
  const now = Date.now();
  const hit = districtMonthCache.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.trades;
  }
  const trades = await fetchMonthTrades(serviceKey, code, ym).catch(() => [] as Trade[]);
  districtMonthCache.set(key, { trades, expiresAt: now + CACHE_TTL_MS });
  return trades;
}

/**
 * 선택한 아파트의 최근 20년(2006년 1월 ~ 현재) 국토교통부 실거래가 이력을 법정동+단지명 기준으로 정확히 조회합니다.
 */
export const fetchApartmentTradeHistory = createServerFn({ method: "GET" })
  .inputValidator((d) =>
    z
      .object({
        apartmentName: z.string().min(1).max(100),
        address: z.string().min(1).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<ApartmentTradeHistoryResult> => {
    const serviceKey = process.env["DATA_GO_KR_SERVICE_KEY"];
    if (!serviceKey) {
      return { trades: [], yearsCovered: 20, error: null };
    }

    const code = lawdCode(data.address, LAWD_CODES);
    if (!code) {
      return { trades: [], yearsCovered: 20, error: null };
    }

    const aptCacheKey = `${code}:${data.address.trim()}:${data.apartmentName.trim()}`;
    const now = Date.now();
    const cachedApt = historyCache.get(aptCacheKey);
    if (cachedApt && cachedApt.expiresAt > now) {
      return { trades: cachedApt.trades, yearsCovered: 20, error: null };
    }

    // 2006년 1월부터 현재까지 최대 240개월(20년) 조회
    const months = recentMonths(new Date(), 240).filter((ym) => ym >= "200601");
    const matchedAll: Trade[] = [];

    const CONCURRENCY = 32;
    let cursor = 0;

    async function worker() {
      while (cursor < months.length) {
        const idx = cursor++;
        const ym = months[idx];
        if (!ym) break;
        const list = await getMonthTradesCached(serviceKey!, code!, ym);
        if (list.length > 0) {
          const hits = filterComplexTrades(list, data.apartmentName, data.address);
          if (hits.length > 0) {
            matchedAll.push(...hits);
          }
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, months.length) }, () => worker()));

    const sorted = matchedAll.sort((a, b) => a.date.localeCompare(b.date));
    historyCache.set(aptCacheKey, { trades: sorted, expiresAt: now + CACHE_TTL_MS });
    return { trades: sorted, yearsCovered: 20, error: null };
  });
