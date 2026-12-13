import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { LAWD_CODES } from "./lawd-codes.server";
import { lawdCode, nameSimilarity, recentMonths, type Trade } from "./real-price";
import { fetchMonthTrades } from "./real-price.server";

export interface ApartmentTradeHistoryResult {
  trades: Trade[];
  yearsCovered: number;
  error: string | null;
}

// 서버 메모리 캐시: 동일 아파트(법정동코드 + 단지명) 조회 시 즉시 반환
const historyCache = new Map<string, { trades: Trade[]; expiresAt: number }>();
const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6시간

// 동일 시·군·구(lawdCode)의 월별 전체 거래 캐시: 같은 구의 다른 아파트 클릭 시 API 재호출 없이 0.01초 만에 필터링!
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
 * 선택한 아파트의 최근 20년(2006년 실거래가 공개제도 시행 이후 ~ 현재, 최대 240개월) 국토교통부 실거래가 이력을 고속 병렬 조회합니다.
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

    const aptCacheKey = `${code}:${data.apartmentName.trim()}`;
    const now = Date.now();
    const cachedApt = historyCache.get(aptCacheKey);
    if (cachedApt && cachedApt.expiresAt > now) {
      return { trades: cachedApt.trades, yearsCovered: 20, error: null };
    }

    // 국토교통부 아파트 실거래가 데이터는 2006년 1월부터 제공되므로 최근 20년(240개월, 200601 이상)을 조회합니다.
    const months = recentMonths(new Date(), 240).filter((ym) => ym >= "200601");
    const allTrades: Trade[] = [];

    // 24개 동시 워커 풀로 240개월치를 약 1~2초 내에 병렬 수집합니다.
    const CONCURRENCY = 24;
    let cursor = 0;

    async function worker() {
      while (cursor < months.length) {
        const idx = cursor++;
        const ym = months[idx];
        if (!ym) break;
        const list = await getMonthTradesCached(serviceKey!, code!, ym);
        if (list.length > 0) {
          // 메모리 절약을 위해 해당 단지명과 유사도 0.6 이상인 거래만 즉시 추려서 적재
          for (const t of list) {
            if (nameSimilarity(data.apartmentName, t.name) >= 0.6) {
              allTrades.push(t);
            }
          }
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, months.length) }, () => worker()));

    if (allTrades.length === 0) {
      historyCache.set(aptCacheKey, { trades: [], expiresAt: now + CACHE_TTL_MS });
      return { trades: [], yearsCovered: 20, error: null };
    }

    const scored = allTrades.map((t) => ({ t, score: nameSimilarity(data.apartmentName, t.name) }));
    const bestScore = Math.max(...scored.map((s) => s.score));
    const matched = scored
      .filter((s) => s.score >= Math.max(0.65, bestScore - 0.08))
      .map((s) => s.t)
      .sort((a, b) => a.date.localeCompare(b.date));

    historyCache.set(aptCacheKey, { trades: matched, expiresAt: now + CACHE_TTL_MS });
    return { trades: matched, yearsCovered: 20, error: null };
  });
