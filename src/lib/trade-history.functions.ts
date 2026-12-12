import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { LAWD_CODES } from "./lawd-codes.server";
import { lawdCode, nameSimilarity, recentMonths, type Trade } from "./real-price";
import { fetchMonthTrades } from "./real-price.server";

export interface ApartmentTradeHistoryResult {
  trades: Trade[];
  error: string | null;
}

/**
 * 선택한 아파트의 최근 24개월 국토교통부 실거래가 이력을 조회합니다.
 * 공개 지도 상세 카드에서 차트를 그리기 위해 인증 없이 조회 가능하며, API 키는 서버에만 유지됩니다.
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
      return { trades: [], error: null };
    }

    const code = lawdCode(data.address, LAWD_CODES);
    if (!code) {
      return { trades: [], error: null };
    }

    // 최근 24개월(2년) 월별 실거래 내역을 병렬로 조회합니다.
    const months = recentMonths(new Date(), 24);
    const BATCH = 6;
    const allTrades: Trade[] = [];

    for (let i = 0; i < months.length; i += BATCH) {
      const slice = months.slice(i, i + BATCH);
      const results = await Promise.all(
        slice.map((ym) => fetchMonthTrades(serviceKey, code, ym).catch(() => [] as Trade[])),
      );
      for (const list of results) allTrades.push(...list);
    }

    // 아파트명이 일치(유사도 0.65 이상)하는 거래만 필터링합니다.
    const scored = allTrades
      .map((t) => ({ t, score: nameSimilarity(data.apartmentName, t.name) }))
      .filter((s) => s.score >= 0.65);

    if (scored.length === 0) {
      return { trades: [], error: null };
    }

    const bestScore = Math.max(...scored.map((s) => s.score));
    const matched = scored
      .filter((s) => s.score >= bestScore - 0.08)
      .map((s) => s.t)
      .sort((a, b) => a.date.localeCompare(b.date));

    return { trades: matched, error: null };
  });
