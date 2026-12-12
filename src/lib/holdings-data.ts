import { queryOptions } from "@tanstack/react-query";
import type { Dataset, HoldingStatus } from "@/data/holdings";
import { supabase } from "@/integrations/supabase/client";

const PAGE = 1000;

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
      supabase.from("members").select("id, name, party, terms").order("name").order("id").range(from, to),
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

  return {
    members,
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
}

export const datasetQuery = queryOptions({
  queryKey: ["dataset"],
  queryFn: fetchDataset,
  staleTime: 60_000,
});
