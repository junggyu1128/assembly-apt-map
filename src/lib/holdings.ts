import type { Apartment, Dataset, Holding, HoldingStatus, Member } from "@/data/holdings";

export interface HoldingDetail extends Holding {
  member: Member;
  apartment: Apartment;
}

/** 24 -> "24억", 18.5 -> "18.5억", -3.2 -> "-3.2억" */
export function formatPrice(eok: number): string {
  const rounded = Number(eok.toFixed(1));
  return `${Object.is(rounded, -0) ? 0 : rounded}억`;
}

/** 차익 표시: +12.3억 / -2.1억 / 0억 */
export function formatPriceDiff(eok: number): string {
  const rounded = Number(eok.toFixed(1));
  if (rounded > 0) return `+${rounded}억`;
  if (rounded < 0) return `${rounded}억`;
  return "0억";
}

/** 전용면적(㎡) -> 평형 환산 (예: 84.9 -> "33평", 59.9 -> "24평") */
export function formatPyeong(areaSqm: number): string {
  if (!Number.isFinite(areaSqm) || areaSqm <= 0) return "";
  const pyeong = Math.round(areaSqm * 0.4);
  return `${Math.max(pyeong, 1)}평`;
}

/** [21, 22] -> "21대, 22대" */
export function formatTerms(terms: number[]): string {
  return terms.map((t) => `${t}대`).join(", ");
}

/** 현재 현직 국회 대수 (등록된 의원들의 최대 대수, 기본 22대) */
export function latestAssemblyTerm(data: Dataset): number {
  let max = 0;
  for (const m of data.members) {
    for (const t of m.terms) {
      if (t > max) max = t;
    }
  }
  return max > 0 ? max : 22;
}

/** 등록된 모든 국회 대수 목록 (내림차순, 예: [22, 21, 20]) */
export function termList(data: Dataset): number[] {
  const set = new Set<number>();
  for (const m of data.members) {
    for (const t of m.terms) set.add(t);
  }
  return [...set].sort((a, b) => b - a);
}

/** 현직(최신 대수) 의원 여부 판별 */
export function isCurrentMember(member: Member, currentTerm: number): boolean {
  return member.terms.includes(currentTerm);
}

function newestFirst(a: Holding, b: Holding): number {
  return b.date.localeCompare(a.date);
}

/**
 * 같은 주소(법정동) 안에서 이름 표기만 미세하게 다른 동일 단지를 하나로 묶기 위한 정규화 키입니다.
 */
export function normalizeComplexKey(name: string, address: string): string {
  const dong = address.trim().split(/\s+/).pop() ?? "";
  const dongStem = dong.replace(/(?:동[0-9]*가?|읍|면|리)$/u, "");
  let clean = name
    .replace(/\([^)]*\)/g, "")
    .replace(/아파트$/u, "")
    .replace(/[\s\-·.,]/g, "")
    .toLowerCase();
  if (dongStem && clean.startsWith(dongStem) && clean.length > dongStem.length + 1) {
    clean = clean.slice(dongStem.length);
  }
  return clean;
}

export interface MergedApartment extends Apartment {
  mergedIds: string[];
}

export function mergeSameApartments(apartments: Apartment[]): MergedApartment[] {
  const byAddr = new Map<string, Apartment[]>();
  for (const apt of apartments) {
    const addrKey = apt.address.trim();
    const list = byAddr.get(addrKey) ?? [];
    list.push(apt);
    byAddr.set(addrKey, list);
  }

  const merged: MergedApartment[] = [];

  for (const list of byAddr.values()) {
    const buckets: { canonical: Apartment; ids: string[]; normKey: string }[] = [];

    for (const apt of list) {
      const normKey = normalizeComplexKey(apt.name, apt.address);
      const found = buckets.find((b) => {
        if (!b.normKey || !normKey) return false;
        if (b.normKey === normKey) return true;
        if (b.normKey.length >= 2 && normKey.length >= 2) {
          if (b.normKey.endsWith(normKey) || normKey.endsWith(b.normKey)) return true;
        }
        return false;
      });

      if (found) {
        found.ids.push(apt.id);
        if (apt.name.length > found.canonical.name.length) {
          found.canonical = apt;
        }
      } else {
        buckets.push({ canonical: apt, ids: [apt.id], normKey });
      }
    }

    for (const b of buckets) {
      merged.push({
        ...b.canonical,
        mergedIds: b.ids,
      });
    }
  }

  return merged;
}

/**
 * 동일 단지 통합 및 전직 의원의 미매도 최종 이력 자동 보정('보유' -> '퇴직 시 보유')을 수행합니다.
 */
export function normalizeDataset(data: Dataset): Dataset {
  const mergedApts = mergeSameApartments(data.apartments);
  const idRedirect = new Map<string, string>();
  for (const m of mergedApts) {
    for (const oldId of m.mergedIds) {
      idRedirect.set(oldId, m.id);
    }
  }

  const currentTerm = latestAssemblyTerm(data);
  const memberMap = new Map(data.members.map((m) => [m.id, m]));

  // 의원+아파트별 가장 최근 신고 내역 찾기
  const mappedHoldings = data.holdings.map((h) => ({
    ...h,
    apartmentId: idRedirect.get(h.apartmentId) ?? h.apartmentId,
  }));

  const latestByMemberApt = new Map<string, Holding>();
  for (const h of mappedHoldings) {
    const key = `${h.memberId}${h.apartmentId}`;
    const prev = latestByMemberApt.get(key);
    if (!prev || h.date > prev.date) latestByMemberApt.set(key, h);
  }

  // 전직(비현직) 의원의 마지막 상태가 '보유'로 남아 있으면 '퇴직 시 보유'로 자동 정규화
  const normalizedHoldings = mappedHoldings.map((h) => {
    const member = memberMap.get(h.memberId);
    if (!member || isCurrentMember(member, currentTerm)) return h;
    const key = `${h.memberId}${h.apartmentId}`;
    const isLatest = latestByMemberApt.get(key)?.id === h.id;
    if (isLatest && h.status === "보유") {
      return { ...h, status: "퇴직 시 보유" as HoldingStatus };
    }
    return h;
  });

  return {
    apartments: mergedApts.map(({ mergedIds: _omit, ...apt }) => apt),
    members: data.members,
    holdings: normalizedHoldings,
  };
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
  area: number;
  price: number;
  date: string;
}

export function recentTradesForApartment(data: Dataset, apartmentId: string): RecentTrade[] {
  const byArea = new Map<number, RecentTrade>();
  for (const h of data.holdings) {
    if (h.apartmentId !== apartmentId || h.recentPrice === null || h.recentDealDate === null) continue;
    const prev = byArea.get(h.area);
    if (!prev || h.recentDealDate > prev.date) {
      byArea.set(h.area, { area: h.area, price: h.recentPrice, date: h.recentDealDate });
    }
  }
  return [...byArea.values()].sort((a, b) => b.date.localeCompare(a.date) || a.area - b.area);
}

export function bubblePrice(data: Dataset, apartmentId: string): string {
  const recent = recentTradesForApartment(data, apartmentId)[0];
  if (recent) {
    const py = formatPyeong(recent.area);
    return py ? `${formatManwon(recent.price)} · ${py}` : formatManwon(recent.price);
  }
  const latest = holdingsForApartment(data, apartmentId)[0];
  if (!latest) return "-";
  const py = formatPyeong(latest.area);
  return py ? `${formatPrice(latest.price)} · ${py}(신고)` : formatPrice(latest.price);
}

export function holdingValuation(
  data: Dataset,
  holding: Holding,
): { currentEok: number; diffEok: number; isRecentTrade: boolean; dealDate: string | null } {
  if (holding.recentPrice !== null) {
    const currentEok = holding.recentPrice / 10000;
    return {
      currentEok,
      diffEok: currentEok - holding.price,
      isRecentTrade: true,
      dealDate: holding.recentDealDate,
    };
  }
  const aptTrades = recentTradesForApartment(data, holding.apartmentId);
  if (aptTrades.length > 0) {
    const closest = aptTrades.reduce((best, cur) =>
      Math.abs(cur.area - holding.area) < Math.abs(best.area - holding.area) ? cur : best,
    );
    if (Math.abs(closest.area - holding.area) <= 15) {
      const currentEok = closest.price / 10000;
      return {
        currentEok,
        diffEok: currentEok - holding.price,
        isRecentTrade: true,
        dealDate: closest.date,
      };
    }
  }
  return {
    currentEok: holding.price,
    diffEok: 0,
    isRecentTrade: false,
    dealDate: null,
  };
}

/** 이름으로 의원 검색. 빈 검색어는 전체 의원을 돌려줍니다. */
export function searchMembers(data: Dataset, query: string): Member[] {
  const q = query.replace(/\s+/g, "");
  if (!q) return data.members;
  return data.members.filter((m) => m.name.includes(q));
}

/**
 * 지도 필터:
 * - current (기본값): 현직(최신 대수, 예: 22대) 국회의원 기준
 * - all: 역대 전체 포함 모든 내역
 * - status: 보유중 / 매도완료 / 퇴직 시 보유
 * - party: 정당별
 * - term: 특정 대수별 (20대, 21대, 22대 등)
 */
export type MapFilter =
  | { kind: "current" }
  | { kind: "all" }
  | { kind: "status"; status: HoldingStatus }
  | { kind: "party"; party: string }
  | { kind: "term"; term: number };

/** 등록된 정당 목록 (가나다순) */
export function partyList(data: Dataset): string[] {
  return [...new Set(data.members.map((m) => m.party).filter((p) => p !== ""))].sort((a, b) =>
    a.localeCompare(b, "ko"),
  );
}

/** 필터에 맞는 아파트만 돌려줍니다. */
export function filterApartments(data: Dataset, filter: MapFilter): Apartment[] {
  if (filter.kind === "all") return data.apartments;
  const keep = new Set<string>();

  if (filter.kind === "current") {
    const curTerm = latestAssemblyTerm(data);
    const currentMemberIds = new Set(
      data.members.filter((m) => isCurrentMember(m, curTerm)).map((m) => m.id),
    );
    for (const h of data.holdings) {
      if (currentMemberIds.has(h.memberId)) keep.add(h.apartmentId);
    }
  } else if (filter.kind === "term") {
    const termMemberIds = new Set(
      data.members.filter((m) => m.terms.includes(filter.term)).map((m) => m.id),
    );
    for (const h of data.holdings) {
      if (termMemberIds.has(h.memberId)) keep.add(h.apartmentId);
    }
  } else if (filter.kind === "party") {
    const members = new Set(data.members.filter((m) => m.party === filter.party).map((m) => m.id));
    for (const h of data.holdings) if (members.has(h.memberId)) keep.add(h.apartmentId);
  } else {
    const latest = new Map<string, Holding>();
    for (const h of data.holdings) {
      const key = `${h.memberId}${h.apartmentId}`;
      const prev = latest.get(key);
      if (!prev || h.date > prev.date) latest.set(key, h);
    }
    for (const h of latest.values()) if (h.status === filter.status) keep.add(h.apartmentId);
  }

  return data.apartments.filter((a) => keep.has(a.id));
}

export interface MemberRankItem {
  member: Member;
  activeCount: number;
  soldCount: number;
  totalDeclaredEok: number;
  totalEstimatedEok: number;
  totalGainEok: number;
  holdings: HoldingDetail[];
}

export interface PartyStatItem {
  party: string;
  memberCount: number;
  activeHoldingsCount: number;
  multiOwnerCount: number;
  totalDeclaredEok: number;
  totalEstimatedEok: number;
  avgEstimatedPerOwnerEok: number;
}

export interface ApartmentRankItem {
  apartment: Apartment;
  displayPriceEok: number;
  isRecentTrade: boolean;
  area: number;
  holders: HoldingDetail[];
}

/** 보유 현황 통계·랭킹 및 정당별 대시보드 데이터 계산 (현직 의원 기준) */
export function computeDashboardStats(data: Dataset) {
  const currentTerm = latestAssemblyTerm(data);
  const membersMap = new Map(
    data.members
      .filter((m) => isCurrentMember(m, currentTerm))
      .map((m) => [m.id, m]),
  );
  const apartmentsMap = new Map(data.apartments.map((a) => [a.id, a]));

  const byMember = new Map<string, HoldingDetail[]>();
  for (const h of data.holdings) {
    const member = membersMap.get(h.memberId);
    const apartment = apartmentsMap.get(h.apartmentId);
    if (!member || !apartment) continue;
    const list = byMember.get(member.id) ?? [];
    list.push({ ...h, member, apartment });
    byMember.set(member.id, list);
  }

  const memberRanks: MemberRankItem[] = [];
  for (const [memberId, list] of byMember) {
    const member = membersMap.get(memberId)!;
    const sorted = list.slice().sort(newestFirst);
    const active = sorted.filter((h) => h.status === "보유");
    const sold = sorted.filter((h) => h.status === "매도");

    let totalDeclaredEok = 0;
    let totalEstimatedEok = 0;
    let totalGainEok = 0;

    for (const h of active) {
      const val = holdingValuation(data, h);
      totalDeclaredEok += h.price;
      totalEstimatedEok += val.currentEok;
      totalGainEok += val.diffEok;
    }

    memberRanks.push({
      member,
      activeCount: active.length,
      soldCount: sold.length,
      totalDeclaredEok: Number(totalDeclaredEok.toFixed(2)),
      totalEstimatedEok: Number(totalEstimatedEok.toFixed(2)),
      totalGainEok: Number(totalGainEok.toFixed(2)),
      holdings: sorted,
    });
  }

  const topMembersByAsset = memberRanks
    .filter((m) => m.activeCount > 0)
    .sort((a, b) => b.totalEstimatedEok - a.totalEstimatedEok || b.totalDeclaredEok - a.totalDeclaredEok);

  const multiOwners = memberRanks
    .filter((m) => m.activeCount >= 2)
    .sort((a, b) => b.activeCount - a.activeCount || b.totalEstimatedEok - a.totalEstimatedEok);

  const partyMap = new Map<string, PartyStatItem>();
  for (const item of memberRanks) {
    const partyName = item.member.party || "무소속";
    const cur = partyMap.get(partyName) ?? {
      party: partyName,
      memberCount: 0,
      activeHoldingsCount: 0,
      multiOwnerCount: 0,
      totalDeclaredEok: 0,
      totalEstimatedEok: 0,
      avgEstimatedPerOwnerEok: 0,
    };
    if (item.activeCount > 0) {
      cur.memberCount += 1;
      cur.activeHoldingsCount += item.activeCount;
      if (item.activeCount >= 2) cur.multiOwnerCount += 1;
      cur.totalDeclaredEok += item.totalDeclaredEok;
      cur.totalEstimatedEok += item.totalEstimatedEok;
    }
    partyMap.set(partyName, cur);
  }

  const partyStats = [...partyMap.values()]
    .map((p) => ({
      ...p,
      totalDeclaredEok: Number(p.totalDeclaredEok.toFixed(1)),
      totalEstimatedEok: Number(p.totalEstimatedEok.toFixed(1)),
      avgEstimatedPerOwnerEok:
        p.memberCount > 0 ? Number((p.totalEstimatedEok / p.memberCount).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.activeHoldingsCount - a.activeHoldingsCount || b.totalEstimatedEok - a.totalEstimatedEok);

  const aptRanks: ApartmentRankItem[] = [];
  for (const apt of data.apartments) {
    const holders = holdingsForApartment(data, apt.id).filter(
      (h) => h.status === "보유" && isCurrentMember(h.member, currentTerm),
    );
    if (holders.length === 0) continue;
    const recent = recentTradesForApartment(data, apt.id)[0];
    const topHolder = holders[0]!;
    const displayPriceEok = recent ? recent.price / 10000 : topHolder.price;
    aptRanks.push({
      apartment: apt,
      displayPriceEok: Number(displayPriceEok.toFixed(2)),
      isRecentTrade: Boolean(recent),
      area: recent ? recent.area : topHolder.area,
      holders,
    });
  }
  aptRanks.sort((a, b) => b.displayPriceEok - a.displayPriceEok);

  const totalActiveHoldings = memberRanks.reduce((s, m) => s + m.activeCount, 0);
  const totalSoldHoldings = memberRanks.reduce((s, m) => s + m.soldCount, 0);
  const totalOwnersCount = memberRanks.filter((m) => m.activeCount > 0).length;

  return {
    currentTerm,
    totalActiveHoldings,
    totalSoldHoldings,
    totalOwnersCount,
    multiOwnersCount: multiOwners.length,
    partyStats,
    topMembersByAsset,
    multiOwners,
    topApartments: aptRanks.slice(0, 10),
  };
}
