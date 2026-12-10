import type { Apartment, Dataset, Holding, HoldingStatus, Member } from "@/data/holdings";

export interface HoldingDetail extends Holding {
  member: Member;
  apartment: Apartment;
}

/** 24 -> "24억", 18.5 -> "18.5억" */
export function formatPrice(eok: number): string {
  return `${Number(eok.toFixed(2))}억`;
}

/** [21, 22] -> "21대, 22대" */
export function formatTerms(terms: number[]): string {
  return terms.map((t) => `${t}대`).join(", ");
}

function newestFirst(a: Holding, b: Holding): number {
  return b.date.localeCompare(a.date);
}

function details(data: Dataset, list: Holding[]): HoldingDetail[] {
  const members = new Map(data.members.map((m) => [m.id, m]));
  const apartments = new Map(data.apartments.map((a) => [a.id, a]));
  const out: HoldingDetail[] = [];
  for (const h of list.slice().sort(newestFirst)) {
    const member = members.get(h.memberId);
    const apartment = apartments.get(h.apartmentId);
    if (member && apartment) out.push({ ...h, member, apartment });
  }
  return out;
}

/** 전체 보유/매도 내역 (최신순) */
export function allHoldings(data: Dataset): HoldingDetail[] {
  return details(data, data.holdings);
}

/** 해당 아파트의 보유/매도 내역 (최신순) */
export function holdingsForApartment(data: Dataset, apartmentId: string): HoldingDetail[] {
  return details(
    data,
    data.holdings.filter((h) => h.apartmentId === apartmentId),
  );
}

/** 해당 의원의 보유/매도 이력 (최신순) */
export function holdingsForMember(data: Dataset, memberId: string): HoldingDetail[] {
  return details(
    data,
    data.holdings.filter((h) => h.memberId === memberId),
  );
}

/** 만원 단위 금액을 억으로: 245000 -> "24.5억" */
export function formatManwon(manwon: number): string {
  return formatPrice(manwon / 10000);
}

export interface RecentTrade {
  /** 의원이 신고한 전용면적(㎡). 이 면적에 가장 가까운 거래입니다. */
  area: number;
  /** 만원 */
  price: number;
  date: string;
}

/** 해당 아파트의 최근 실거래가 (면적별 1건, 최근 거래순) */
export function recentTradesForApartment(data: Dataset, apartmentId: string): RecentTrade[] {
  const byArea = new Map<number, RecentTrade>();
  for (const h of data.holdings) {
    if (h.apartmentId !== apartmentId || h.recentPrice === null || h.recentDealDate === null) continue;
    byArea.set(h.area, { area: h.area, price: h.recentPrice, date: h.recentDealDate });
  }
  return [...byArea.values()].sort((a, b) => b.date.localeCompare(a.date) || a.area - b.area);
}

/** 말풍선에 표시할 가격: 최근 실거래가가 있으면 그 값, 없으면 가장 최근 신고가액 */
export function bubblePrice(data: Dataset, apartmentId: string): string {
  const recent = recentTradesForApartment(data, apartmentId)[0];
  if (recent) return formatManwon(recent.price);
  const latest = holdingsForApartment(data, apartmentId)[0];
  return latest ? formatPrice(latest.price) : "-";
}

/** 이름으로 의원 검색. 빈 검색어는 전체 의원을 돌려줍니다. */
export function searchMembers(data: Dataset, query: string): Member[] {
  const q = query.replace(/\s+/g, "");
  if (!q) return data.members;
  return data.members.filter((m) => m.name.includes(q));
}

/** 지도 필터: 전체 / 보유중만 / 매도완료만 / 정당별 (한 번에 하나) */
export type MapFilter =
  | { kind: "all" }
  | { kind: "status"; status: HoldingStatus }
  | { kind: "party"; party: string };

/** 등록된 정당 목록 (가나다순) */
export function partyList(data: Dataset): string[] {
  return [...new Set(data.members.map((m) => m.party).filter((p) => p !== ""))].sort((a, b) =>
    a.localeCompare(b, "ko"),
  );
}

/**
 * 필터에 맞는 아파트만 돌려줍니다.
 * 보유/매도는 의원별로 그 아파트의 가장 최근 내역 상태로 판단합니다 (보유했다가 판 아파트는 매도).
 */
export function filterApartments(data: Dataset, filter: MapFilter): Apartment[] {
  if (filter.kind === "all") return data.apartments;
  const keep = new Set<string>();
  if (filter.kind === "party") {
    const members = new Set(data.members.filter((m) => m.party === filter.party).map((m) => m.id));
    for (const h of data.holdings) if (members.has(h.memberId)) keep.add(h.apartmentId);
  } else {
    const latest = new Map<string, Holding>();
    for (const h of data.holdings) {
      const key = `${h.memberId}\u0001${h.apartmentId}`;
      const prev = latest.get(key);
      if (!prev || h.date > prev.date) latest.set(key, h);
    }
    for (const h of latest.values()) if (h.status === filter.status) keep.add(h.apartmentId);
  }
  return data.apartments.filter((a) => keep.has(a.id));
}
