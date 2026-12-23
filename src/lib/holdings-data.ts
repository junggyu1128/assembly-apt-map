import { queryOptions } from "@tanstack/react-query";
import type { Dataset, HoldingStatus } from "@/data/holdings";
import type { Trade } from "@/lib/real-price";
import { supabase } from "@/integrations/supabase/client";

const PAGE = 1000;
const DATASET_CACHE_KEY = "assembly-apt-dataset-v1";

interface CachedDatasetPayload {
  updatedAt: number;
  data: Dataset;
}

export function readCachedDataset(): CachedDatasetPayload | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.localStorage.getItem(DATASET_CACHE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<CachedDatasetPayload>;
    if (
      !parsed ||
      typeof parsed.updatedAt !== "number" ||
      !parsed.data ||
      !Array.isArray(parsed.data.members) ||
      !Array.isArray(parsed.data.apartments) ||
      !Array.isArray(parsed.data.holdings)
    ) {
      return undefined;
    }
    return { updatedAt: parsed.updatedAt, data: parsed.data };
  } catch {
    return undefined;
  }
}

export function saveCachedDataset(data: Dataset): void {
  if (typeof window === "undefined") return;
  try {
    const payload: CachedDatasetPayload = { updatedAt: Date.now(), data };
    window.localStorage.setItem(DATASET_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // 저장 용량 초과 또는 시크릿 모드 차단 시 무시
  }
}

// 한 번에 최대 1000행만 내려오므로 끝까지 나눠서 읽습니다.
async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

export async function fetchDataset(): Promise<Dataset> {
  const [members, apartments, holdings] = await Promise.all([
    readAll((from, to) =>
      supabase.from("members").select("id, name, party, terms, photo_url").order("name").order("id").range(from, to),
    ),
    readAll((from, to) =>
      supabase.from("apartments").select("id, name, address, lat, lng").order("name").order("id").range(from, to),
    ),
    readAll((from, to) =>
      supabase
        .from("holdings")
        .select("id, member_id, apartment_id, area, ownership, status, price, date, recent_price, recent_deal_date")
        .order("date", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);

  const result: Dataset = {
    members: members.map((m) => {
      const rawParty = (m.party ?? "").trim();
      const isMissing = !rawParty || rawParty === "미기재" || rawParty === "미분류" || rawParty === "null";
      const terms = Array.isArray(m.terms) ? m.terms : [];
      let party = rawParty;
      // DB 정당 누락 의원 임시 보정 (예: 22대 이주영 의원 -> 개혁신당)
      if (isMissing && m.name === "이주영" && terms.includes(22)) {
        party = "개혁신당";
      }
      return {
        id: m.id,
        name: m.name,
        party,
        terms,
        photoUrl: (m as { photo_url?: string | null }).photo_url ?? null,
      };
    }),
    apartments,
    holdings: holdings.map((h) => ({
      id: h.id,
      memberId: h.member_id,
      apartmentId: h.apartment_id,
      area: Number(h.area),
      ownership: h.ownership,
      status: h.status as HoldingStatus,
      price: Number(h.price),
      date: h.date,
      recentPrice: h.recent_price === null ? null : Number(h.recent_price),
      recentDealDate: h.recent_deal_date,
    })),
  };

  saveCachedDataset(result);
  return result;
}

export const datasetQuery = queryOptions({
  queryKey: ["dataset"],
  queryFn: fetchDataset,
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
});


export interface CompactChartPoint {
  d: string; // YYYY-MM-DD
  a: number; // area (㎡)
  p: number; // price (만원)
}

/**
 * 사전 생성된 모든 아파트의 20년 실거래가 차트 캐시(`apartment_chart_cache`)를
 * 앱 초기 지도 로딩 이후 백그라운드에서 1회 프리로드합니다.
 */
export async function fetchAllChartCaches(): Promise<Map<string, Trade[]>> {
  const map = new Map<string, Trade[]>();
  const CACHE_PAGE = 200;
  try {
    for (let from = 0; ; from += CACHE_PAGE) {
      const { data: rows, error } = await (supabase as unknown as {
        from: (t: string) => {
          select: (c: string) => {
            order: (col: string) => {
              range: (f: number, t: number) => PromiseLike<{
                data: { apartment_id: string; points: CompactChartPoint[] }[] | null;
                error: { message: string } | null;
              }>;
            };
          };
        };
      })
        .from("apartment_chart_cache")
        .select("apartment_id, points")
        .order("apartment_id")
        .range(from, from + CACHE_PAGE - 1);
      if (error || !rows || rows.length === 0) break;
      for (const r of rows) {
        if (!Array.isArray(r.points) || r.points.length === 0) continue;
        map.set(
          r.apartment_id,
          r.points.map((pt) => ({
            name: "",
            area: Number(pt.a),
            price: Number(pt.p),
            date: pt.d,
            floor: null,
          })),
        );
      }
      if (rows.length < CACHE_PAGE) break;
    }
  } catch {
    // 테이블 미생성 시 빈 맵 반환
  }
  return map;
}

export const chartCacheQuery = queryOptions({
  queryKey: ["apartment-chart-cache-all"],
  queryFn: fetchAllChartCaches,
  staleTime: Infinity,
  gcTime: Infinity,
});
