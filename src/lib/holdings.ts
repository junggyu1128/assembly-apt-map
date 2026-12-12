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
  // 아파트 공급면적 기준 근사 환산 (전용면적 / 3.3058 * 1.32 ≈ 전용면적 * 0.4)
  const pyeong = Math.round(areaSqm * 0.4);
  return `${Math.max(pyeong, 1)}평`;
}

/** [21, 22] -> "21대, 22대" */
export function formatTerms(terms: number[]): string {
  return terms.map((t) => `${t}대`).join(", ");
}

function newestFirst(a: Holding, b: Holding): number {
  return b.date.localeCompare(a.date);
}

/**
 * 같은 주소(법정동) 안에서 이름 표기만 미세하게 다른 동일 단지를 하나로 묶기 위한 정규화 키입니다.
 * 예: "동남타운아파트" == "동남타운", "홍제원현대아파트" == "홍제원현대",
 *     "여의도시범아파트" == "시범", "개포주공아파트" == "주공아파트"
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
  /** 병합된 원본 apartment ID 목록 */
  mergedIds: string[];
}

/**
 * DB에 "동남타운"과 "동남타운아파트"처럼 분리 저장된 동일 단지를 지도·상세 시트에서 하나로 통합합니다.
 */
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
        // "주공" vs "개포주공", "시범" vs "여의도시범" 처럼 한쪽이 다른 쪽에 완전히 포함되고 이름 끝이 같을 때
        if (b.normKey.length >= 2 && normKey.length >= 2) {
          if (b.normKey.endsWith(normKey) || normKey.endsWith(b.normKey)) return true;
        }
        return false;
      });

      if (found) {
        found.ids.push(apt.id);
        // "동남타운"보다 "동남타운아파트"처럼 더 정식 명칭에 가까운 이름을 대표 이름으로 선택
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

/** 모든 조회·지도·통계 로직이 동일 단지 통합을 반영하도록 정규화한 Dataset을 반환합니다. */
export function normalizeDataset(data: Dataset): Dataset {
  const mergedApts = mergeSameApartments(data.apartments);
  const idRedirect = new Map<string, string>();
  for (const m of mergedApts) {
    for (const oldId of m.mergedIds) {
      idRedirect.set(oldId, m.id);
    }
  }

  return {
    apartments: mergedApts.map(({ mergedIds: _omit, ...apt }) => apt),
    members: data.members,
    holdings: data.holdings.map((h) => ({
      ...h,
      apartmentId: idRedirect.get(h.apartmentId) ?? h.apartmentId,
    })),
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
    const prev = byArea.get(h.area);
    if (!prev || h.recentDealDate > prev.date) {
      byArea.set(h.area, { area: h.area, price: h.recentPrice, date: h.recentDealDate });
    }
  }
  return [...byArea.values()].sort((a, b) => b.date.localeCompare(a.date) || a.area - b.area);
}

/**
 * 말풍선에 표시할 가격 & 평수:
 * - 최근 실거래가가 있으면: "39.5억 · 33평" (의원 신고 평형 기준 매칭된 실거래가)
 * - 최근 실거래가가 없으면: "24억 · 33평(신고)"
 */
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

/** 개별 보유 내역 1건의 현재 추정 시세(억)와 시세차익(억) 계산 */
export function holdingValuation(
  data: Dataset,
  holding: Holding,
): { currentEok: number; diffEok: number; isRecentTrade: boolean; dealDate: string | null } {
  // 1순위: 해당 내역 자체에 매칭된 최근 실거래가
  if (holding.recentPrice !== null) {
    const currentEok = holding.recentPrice / 10000;
    return {
      currentEok,
      diffEok: currentEok - holding.price,
      isRecentTrade: true,
      dealDate: holding.recentDealDate,
    };
  }
  // 2순위: 같은 아파트의 유사 면적 최근 실거래가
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
  // 3순위: 실거래가 없으면 신고가액 기준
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

/** 지도 필터: 전체 / 보유중만 / 매도완료만 / 정당별 */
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

/** 보유 현황 통계·랭킹 및 정당별 대시보드 데이터 계산 */
export function computeDashboardStats(data: Dataset) {
  const membersMap = new Map(data.members.map((m) => [m.id, m]));
  const apartmentsMap = new Map(data.apartments.map((a) => [a.id, a]));

  // 의원별 최신 상태 기준保有/매도 분류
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

  // 추정 시세 총액 순 정렬 (보유 아파트 있는 의원 우선)
  const topMembersByAsset = memberRanks
    .filter((m) => m.activeCount > 0)
    .sort((a, b) => b.totalEstimatedEok - a.totalEstimatedEok || b.totalDeclaredEok - a.totalDeclaredEok);

  const multiOwners = memberRanks
    .filter((m) => m.activeCount >= 2)
    .sort((a, b) => b.activeCount - a.activeCount || b.totalEstimatedEok - a.totalEstimatedEok);

  // 정당별 통계 집계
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

  // 최고가 아파트 TOP 10 (보유중 기준)
  const aptRanks: ApartmentRankItem[] = [];
  for (const apt of data.apartments) {
    const holders = holdingsForApartment(data, apt.id).filter((h) => h.status === "보유");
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
