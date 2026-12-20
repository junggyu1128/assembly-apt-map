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

/** 단지명 끝의 '건물', '건 물' 등 불필요한 접미어 제거 */
export function cleanApartmentDisplayName(name: string): string {
  return name
    .replace(/\s*건\s*물\s*$/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 같은 주소(법정동/읍/면) 안에서 이름 표기만 미세하게 다른 동일 단지를 하나로 묶기 위한 정규화 키입니다.
 */
/**
 * 말풍선에 표시할 아파트명 정제:
 * 1) 앞부분 주소(시/도, 시/군/구, 읍/면/동/가/리, 지번) 제거
 * 2) '아파트', '건물' 단어 전부 제거
 * 예: "송파구 잠실동 86 아시아선수촌 아파트" -> "아시아선수촌"
 */
export function formatBubbleApartmentName(name: string, address?: string): string {
  let s = cleanApartmentDisplayName(name);
  // 앞부분 시/도, 시/군/구, 읍/면/동/가/리, 번지(숫자, 숫자-숫자, 산숫자) 반복 제거
  const addrPrefixRe =
    /^(?:(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)(?:특별시|광역시|특별자치시|특별자치도|도)?|[가-힣]{1,5}(?:시|군|구)|[가-힣0-9]{1,6}(?:동[0-9]*가?|읍|면|리)|산?\d+(?:-\d+)?(?:번지)?)\s+/u;
  for (let i = 0; i < 6; i++) {
    const next = s.replace(addrPrefixRe, "");
    if (next === s) break;
    s = next;
  }
  // 주소 문자열이 그대로 앞에 붙은 경우 제거
  if (address) {
    const cleanAddr = address.trim();
    if (cleanAddr && s.startsWith(cleanAddr)) {
      s = s.slice(cleanAddr.length).trim();
    }
  }
  // '아파트' 단어 전부 제거
  s = s.replace(/아파트/gu, "").replace(/\s+/g, " ").trim();
  if (!s) {
    // '부림동 아파트'처럼 동명만 남아 전부 지워진 경우 동명 유지 ('아파트' 제외)
    return cleanApartmentDisplayName(name).replace(/아파트/gu, "").trim() || name.trim();
  }
  return s;
}

export function normalizeComplexKey(name: string, address: string): string {
  const dong = address.trim().split(/\s+/).pop() ?? "";
  const dongStem = dong.replace(/(?:동[0-9]*가?|읍|면|리)$/u, "");
  let clean = cleanApartmentDisplayName(name)
    .replace(/\([^)]*\)/g, "")
    .replace(/^[가-힣]{1,5}(?:동[0-9]*가?|리)\s+/u, "")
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
      const cleanedName = cleanApartmentDisplayName(apt.name);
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
        const curCleanLen = cleanApartmentDisplayName(found.canonical.name).length;
        const hadGarbage = /건\s*물/.test(found.canonical.name);
        const newHasGarbage = /건\s*물/.test(apt.name);
        if ((hadGarbage && !newHasGarbage) || (!newHasGarbage && cleanedName.length > curCleanLen)) {
          found.canonical = { ...apt, name: cleanedName };
        }
      } else {
        buckets.push({
          canonical: { ...apt, name: cleanedName },
          ids: [apt.id],
          normKey,
        });
      }
    }

    for (const b of buckets) {
      merged.push({
        ...b.canonical,
        mergedIds: b.ids,
      });
    }
  }

  // 좌표가 사실상 동일한 위치(약 35m 이내)의 중복 단지 마커/말풍선 병합
  const coordBuckets: MergedApartment[] = [];
  for (const apt of merged) {
    const existing = coordBuckets.find(
      (b) => Math.abs(b.lat - apt.lat) < 0.00035 && Math.abs(b.lng - apt.lng) < 0.00035,
    );
    if (existing) {
      existing.mergedIds = [...new Set([...existing.mergedIds, ...apt.mergedIds, apt.id])];
      if (apt.name.length > existing.name.length && !/건\s*물/.test(apt.name)) {
        existing.name = apt.name;
      }
    } else {
      coordBuckets.push({ ...apt });
    }
  }
  return coordBuckets;
}

const PARTY_22_FALLBACK: Record<string, string> = {"강대식": "국민의힘", "강민국": "국민의힘", "강선영": "국민의힘", "강승규": "국민의힘", "고동진": "국민의힘", "곽규택": "국민의힘", "구자근": "국민의힘", "권영진": "국민의힘", "김건": "국민의힘", "김기현": "국민의힘", "김도읍": "국민의힘", "김미애": "국민의힘", "김민전": "국민의힘", "김상훈": "국민의힘", "김석기": "국민의힘", "김선교": "국민의힘", "김성원": "국민의힘", "김승수": "국민의힘", "김예지": "국민의힘", "김용태": "국민의힘", "김위상": "국민의힘", "김재섭": "국민의힘", "김정재": "국민의힘", "김종양": "국민의힘", "김태호": "국민의힘", "김형동": "국민의힘", "김희정": "국민의힘", "나경원": "국민의힘", "박대출": "국민의힘", "박덕흠": "국민의힘", "박상웅": "국민의힘", "박성민": "국민의힘", "박성훈": "국민의힘", "박정하": "국민의힘", "박충권": "국민의힘", "박형수": "국민의힘", "배준영": "국민의힘", "백종헌": "국민의힘", "서명옥": "국민의힘", "서범수": "국민의힘", "서일준": "국민의힘", "서지영": "국민의힘", "성일종": "국민의힘", "송석준": "국민의힘", "송언석": "국민의힘", "신동욱": "국민의힘", "신성범": "국민의힘", "안상훈": "국민의힘", "안철수": "국민의힘", "엄태영": "국민의힘", "유상범": "국민의힘", "유영하": "국민의힘", "유용원": "국민의힘", "윤상현": "국민의힘", "윤영석": "국민의힘", "윤재옥": "국민의힘", "이달희": "국민의힘", "이만희": "국민의힘", "이양수": "국민의힘", "이인선": "국민의힘", "이종배": "국민의힘", "이종욱": "국민의힘", "이철규": "국민의힘", "이헌승": "국민의힘", "임이자": "국민의힘", "임종득": "국민의힘", "장동혁": "국민의힘", "정동만": "국민의힘", "정성국": "국민의힘", "정점식": "국민의힘", "조경태": "국민의힘", "조배숙": "국민의힘", "조승환": "국민의힘", "조은희": "국민의힘", "조정훈": "국민의힘", "조지연": "국민의힘", "주호영": "국민의힘", "진종오": "국민의힘", "최수진": "국민의힘", "최은석": "국민의힘", "최형두": "국민의힘", "추경호": "국민의힘", "한기호": "국민의힘", "한지아": "국민의힘", "김재원": "조국혁신당", "백선희": "조국혁신당", "황운하": "조국혁신당", "이준석": "개혁신당", "윤종오": "진보당", "전종덕": "진보당", "정혜경": "진보당", "용혜인": "기본소득당", "한창민": "사회민주당", "우원식": "무소속", "최혁진": "무소속", "이춘석": "무소속", "강선우": "무소속", "강득구": "더불어민주당", "강준현": "더불어민주당", "곽상언": "더불어민주당", "권칠승": "더불어민주당", "권향엽": "더불어민주당", "김교흥": "더불어민주당", "김기표": "더불어민주당", "김남희": "더불어민주당", "김문수": "더불어민주당", "김병기": "더불어민주당", "김병주": "더불어민주당", "김성회": "더불어민주당", "김승원": "더불어민주당", "김영배": "더불어민주당", "김영호": "더불어민주당", "김영환": "더불어민주당", "김용민": "더불어민주당", "김원이": "더불어민주당", "김윤": "더불어민주당", "김정호": "더불어민주당", "김주영": "더불어민주당", "김준혁": "더불어민주당", "김태년": "더불어민주당", "김태선": "더불어민주당", "김한규": "더불어민주당", "김현": "더불어민주당", "김현정": "더불어민주당", "노종면": "더불어민주당", "문금주": "더불어민주당", "문대림": "더불어민주당", "문정복": "더불어민주당", "문진석": "더불어민주당", "민병덕": "더불어민주당", "민홍철": "더불어민주당", "박균택": "더불어민주당", "박민규": "더불어민주당", "박범계": "더불어민주당", "박성준": "더불어민주당", "박수현": "더불어민주당", "박용갑": "더불어민주당", "박정현": "더불어민주당", "박주민": "더불어민주당", "박지원": "더불어민주당", "박지혜": "더불어민주당", "박찬대": "더불어민주당", "박해철": "더불어민주당", "박홍근": "더불어민주당", "박홍배": "더불어민주당", "백승아": "더불어민주당", "복기왕": "더불어민주당", "서미화": "더불어민주당", "서삼석": "더불어민주당", "서영교": "더불어민주당", "서영석": "더불어민주당", "소병훈": "더불어민주당", "손명수": "더불어민주당", "송기헌": "더불어민주당", "송옥주": "더불어민주당", "송재봉": "더불어민주당", "안도걸": "더불어민주당", "안태준": "더불어민주당", "안호영": "더불어민주당", "양문석": "더불어민주당", "양부남": "더불어민주당", "어기구": "더불어민주당", "염태영": "더불어민주당", "오기형": "더불어민주당", "위성곤": "더불어민주당", "유동수": "더불어민주당", "윤건영": "더불어민주당", "윤종군": "더불어민주당", "윤후덕": "더불어민주당", "이개호": "더불어민주당", "이건태": "더불어민주당", "이광희": "더불어민주당", "이성윤": "더불어민주당", "이소영": "더불어민주당", "이언주": "더불어민주당", "이연희": "더불어민주당", "이용선": "더불어민주당", "이원택": "더불어민주당", "이인영": "더불어민주당", "이재강": "더불어민주당", "이재관": "더불어민주당", "이재정": "더불어민주당", "이정문": "더불어민주당", "이정헌": "더불어민주당", "이학영": "더불어민주당", "이해식": "더불어민주당", "이훈기": "더불어민주당", "임미애": "더불어민주당", "임호선": "더불어민주당", "장종태": "더불어민주당", "장철민": "더불어민주당", "전재수": "더불어민주당", "전진숙": "더불어민주당", "전현희": "더불어민주당", "정을호": "더불어민주당", "정일영": "더불어민주당", "정준호": "더불어민주당", "정진욱": "더불어민주당", "정청래": "더불어민주당", "정태호": "더불어민주당", "조계원": "더불어민주당", "조승래": "더불어민주당", "조인철": "더불어민주당", "조정식": "더불어민주당", "주철현": "더불어민주당", "진성준": "더불어민주당", "천준호": "더불어민주당", "최기상": "더불어민주당", "최민희": "더불어민주당", "추미애": "더불어민주당", "한준호": "더불어민주당", "허성무": "더불어민주당", "허종식": "더불어민주당", "홍기원": "더불어민주당", "황명선": "더불어민주당", "황정아": "더불어민주당"};
function resolveMemberParty(member: Member): string {
  const p = member.party?.trim();
  if (p) return p;
  return PARTY_22_FALLBACK[member.name] ?? "";
}

/**
 * 1) 동일 단지 통합
 * 2) 동일 의원 + 동일 아파트 연도별 중복 내역 중 가장 최근 기준일 1건만 유지
 * 3) 매도 완료('매도')된 내역은 전부 제외 (보유 및 퇴직 시 보유만 유지)
 * 4) 전직 의원의 미매도 최종 이력('보유' -> '퇴직 시 보유') 자동 보정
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

  const mappedHoldings = data.holdings.map((h) => {
    // 원본 재산신고에서 소수점이 누락된 면적(예: 134870 -> 134.87㎡) 자동 보정
    let fixedArea = h.area;
    while (fixedArea > 1000) fixedArea = Number((fixedArea / 1000).toFixed(2));
    return {
      ...h,
      area: fixedArea,
      apartmentId: idRedirect.get(h.apartmentId) ?? h.apartmentId,
    };
  });

  // 동일 의원 + 동일 아파트에 대해 가장 최근 기준일 1건 + 최초 매수가(purchasePrice)를 함께 추적합니다.
  const latestByMemberApt = new Map<string, Holding>();
  const earliestPurchaseByMemberApt = new Map<string, { date: string; price: number }>();
  for (const h of mappedHoldings) {
    const key = `${h.memberId} ${h.apartmentId}`;
    const prev = latestByMemberApt.get(key);
    if (!prev || h.date > prev.date) {
      latestByMemberApt.set(key, h);
    } else if (h.date === prev.date && (h.status as string) === "매도" && (prev.status as string) !== "매도") {
      latestByMemberApt.set(key, h);
    }
    const prevEarly = earliestPurchaseByMemberApt.get(key);
    if (!prevEarly || h.date < prevEarly.date) {
      earliestPurchaseByMemberApt.set(key, { date: h.date, price: h.price });
    }
  }
  for (const [key, h] of latestByMemberApt) {
    const early = earliestPurchaseByMemberApt.get(key);
    if (early) {
      latestByMemberApt.set(key, { ...h, purchasePrice: early.price });
    }
  }

  // 의원별 가장 최근 재산공개 기준일 계산 (과거 신고에는 있었으나 최신 신고에서 빠진 아파트 판별용)
  const memberLatestDate = new Map<string, string>();
  for (const h of mappedHoldings) {
    const prev = memberLatestDate.get(h.memberId);
    if (!prev || h.date > prev) memberLatestDate.set(h.memberId, h.date);
  }

  const aptMapForNorm = new Map(mergedApts.map((a) => [a.id, a]));
  const latestHoldingsByMember = new Map<string, Holding[]>();
  for (const h of latestByMemberApt.values()) {
    const mDate = memberLatestDate.get(h.memberId);
    if (mDate && h.date === mDate) {
      const list = latestHoldingsByMember.get(h.memberId) ?? [];
      list.push(h);
      latestHoldingsByMember.set(h.memberId, list);
    }
  }

  // 매도 내역을 포함해 최종 상태 기준으로 정규화합니다.
  const activeOnlyHoldings: Holding[] = [];
  for (const h of latestByMemberApt.values()) {
    if (h.status === "매도") {
      activeOnlyHoldings.push(h);
      continue;
    }

    const member = memberMap.get(h.memberId);
    const mLatestDate = memberLatestDate.get(h.memberId);

    // 해당 의원이 더 최근 날짜에 재산공개를 했는데 그 목록에 이 아파트가 없다면:
    // 1) 같은 법정동 + 같은 전용면적(±1㎡)의 최신 신고 건이 있으면 단지명 표기 변경에 따른 중복이므로 제외
    // 2) 그 외에는 최신 신고 시점에 이미 처분(매도)된 것이므로 상태를 '매도'로 보정
    if (mLatestDate && h.date < mLatestDate) {
      const hApt = aptMapForNorm.get(h.apartmentId);
      const hAddr = hApt?.address.trim() ?? "";
      const latestList = latestHoldingsByMember.get(h.memberId) ?? [];
      const isRenamedDuplicate = latestList.some((lh) => {
        const lApt = aptMapForNorm.get(lh.apartmentId);
        return (
          lApt &&
          hAddr !== "" &&
          lApt.address.trim() === hAddr &&
          Math.abs(lh.area - h.area) <= 1.0
        );
      });
      if (isRenamedDuplicate) continue;
      activeOnlyHoldings.push({ ...h, status: "매도" });
      continue;
    }

    if (!member || isCurrentMember(member, currentTerm)) {
      activeOnlyHoldings.push({ ...h, status: "보유" });
    } else {
      activeOnlyHoldings.push({ ...h, status: "퇴직 시 보유" });
    }
  }

  const validAptIds = new Set(activeOnlyHoldings.map((h) => h.apartmentId));
  const validMemberIds = new Set(activeOnlyHoldings.map((h) => h.memberId));

  const resolvedMembers = data.members
    .filter((m) => validMemberIds.has(m.id))
    .map((m) => ({
      ...m,
      party: resolveMemberParty(m),
    }));

  const resolvedApartments = mergedApts.filter((a) => validAptIds.has(a.id));

  return {
    apartments: resolvedApartments,
    members: resolvedMembers,
    holdings: activeOnlyHoldings,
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

/** 전체 보유 내역 (최신순) */
export function allHoldings(data: Dataset): HoldingDetail[] {
  return details(data, data.holdings);
}

/** 해당 아파트의 보유 내역 (최신순) */
export function holdingsForApartment(data: Dataset, apartmentId: string): HoldingDetail[] {
  return details(
    data,
    data.holdings.filter((h) => h.apartmentId === apartmentId),
  );
}

/** 해당 의원의 보유 이력 (최신순) */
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
  const byPyeong = new Map<string, RecentTrade>();
  for (const h of data.holdings) {
    if (h.apartmentId !== apartmentId || h.recentPrice === null || h.recentDealDate === null) continue;
    const pyKey = formatPyeong(h.area) || String(Math.round(h.area));
    const prev = byPyeong.get(pyKey);
    if (!prev || h.recentDealDate > prev.date) {
      byPyeong.set(pyKey, { area: h.area, price: h.recentPrice, date: h.recentDealDate });
    }
  }
  return [...byPyeong.values()].sort((a, b) => a.area - b.area);
}

/**
 * 말풍선에 표시할 가격 & 평수:
 * - 최근 실거래가가 있으면: "39.5억 · 33평"
 * - 최근 실거래가가 없으면: "24억 · 33평"
 */
export function bubblePrice(
  data: Dataset,
  apartmentId: string,
  chartCacheMap?: Map<string, { area: number; price: number; date: string }[]>,
): string {
  const recent = recentTradesForApartment(data, apartmentId)[0];
  if (recent) {
    const py = formatPyeong(recent.area);
    return py ? `${formatManwon(recent.price)}(${py})` : formatManwon(recent.price);
  }

  // holdings.recent_price가 비어 있더라도 사전 집계된 20년 실거래가 캐시(apartment_chart_cache)에서 최신 실거래가를 조회합니다.
  if (chartCacheMap) {
    const apt = data.apartments.find((a) => a.id === apartmentId);
    const ids = apt?.mergedIds?.length ? apt.mergedIds : [apartmentId];
    const cachedTrades = ids.flatMap((id) => chartCacheMap.get(id) ?? []);
    if (cachedTrades.length > 0) {
      const heldAreas = data.holdings
        .filter((h) => h.apartmentId === apartmentId && Number.isFinite(h.area) && h.area > 0)
        .map((h) => h.area);

      // 의원 보유 평형(±15㎡)과 일치하는 거래 중 가장 최신 거래를 우선 선택
      let pool = cachedTrades;
      if (heldAreas.length > 0) {
        const matched = cachedTrades.filter((t) =>
          heldAreas.some((ha) => Math.abs(t.area - ha) <= 15),
        );
        if (matched.length > 0) pool = matched;
      }

      const latest = pool.reduce((best, cur) => (cur.date > best.date ? cur : best));
      const py = formatPyeong(latest.area);
      return py ? `${formatManwon(latest.price)}(${py})` : formatManwon(latest.price);
    }
  }

  return "실거래 없음";
}

export function isApartmentSoldOut(data: Dataset, apartmentId: string): boolean {
  const list = data.holdings.filter((h) => h.apartmentId === apartmentId);
  if (list.length === 0) return false;
  return list.every((h) => h.status === "매도");
}

export function holdingValuation(
  data: Dataset,
  holding: Holding,
): {
  currentEok: number;
  diffEok: number;
  isRecentTrade: boolean;
  dealDate: string | null;
  isRealized: boolean;
  diffLabel: "차액" | "예상차액";
  purchaseEok: number;
} {
  const purchaseEok = holding.purchasePrice ?? holding.price;

  // 실제 매수 후 매도 완료된 경우: 차액 = 매도가 - 매수가
  if (holding.status === "매도") {
    return {
      currentEok: holding.price,
      diffEok: Number((holding.price - purchaseEok).toFixed(2)),
      isRecentTrade: true,
      dealDate: holding.date,
      isRealized: true,
      diffLabel: "차액",
      purchaseEok,
    };
  }

  // 아직 매도되지 않은 경우: 예상차액 = 최근실거래가 - 매수가
  if (holding.recentPrice !== null) {
    const currentEok = holding.recentPrice / 10000;
    return {
      currentEok,
      diffEok: Number((currentEok - purchaseEok).toFixed(2)),
      isRecentTrade: true,
      dealDate: holding.recentDealDate,
      isRealized: false,
      diffLabel: "예상차액",
      purchaseEok,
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
        diffEok: Number((currentEok - purchaseEok).toFixed(2)),
        isRecentTrade: true,
        dealDate: closest.date,
        isRealized: false,
        diffLabel: "예상차액",
        purchaseEok,
      };
    }
  }
  return {
    currentEok: holding.price,
    diffEok: 0,
    isRecentTrade: false,
    dealDate: null,
    isRealized: false,
    diffLabel: "예상차액",
    purchaseEok,
  };
}

/** 이름으로 의원 검색. 빈 검색어는 전체 의원을 돌려줍니다. */
export function searchMembers(data: Dataset, query: string): Member[] {
  const q = query.replace(/\s+/g, "");
  if (!q) return data.members;
  return data.members.filter((m) => m.name.includes(q));
}

/**
 * 지도 복합 필터 (각 항목을 독립적으로 선택/해제 가능):
 * - scope: "current" (현직 22대 기본) | "all" (역대 전체 포함)
 * - status: undefined (미선택) | "보유" | "퇴직 시 보유"
 * - party: undefined (미선택) | 정당명
 */
export interface MapFilterState {
  scope: "current" | "all";
  status?: HoldingStatus;
  party?: string;
}

/** 등록된 정당 목록 (가나다순) */
export function partyList(data: Dataset): string[] {
  return [...new Set(data.members.map((m) => m.party).filter((p) => p !== ""))].sort((a, b) =>
    a.localeCompare(b, "ko"),
  );
}

/** 복합 필터 조건을 모두 만족하는 아파트만 돌려줍니다. */
export function filterApartments(data: Dataset, filter: MapFilterState): Apartment[] {
  const curTerm = latestAssemblyTerm(data);
  const membersMap = new Map(data.members.map((m) => [m.id, m]));
  const keep = new Set<string>();

  for (const h of data.holdings) {
    const member = membersMap.get(h.memberId);
    if (!member) continue;

    // 1. 보유여부 필터가 선택된 경우
    if (filter.status) {
      if (h.status !== filter.status) continue;
    } else if (filter.scope === "current") {
      // 별도 보유여부 필터가 없고 '현직(22대)' 범위인 경우 현직 의원만 표시
      if (!isCurrentMember(member, curTerm)) continue;
    }

    // 2. 정당 필터가 선택된 경우
    if (filter.party) {
      if (member.party !== filter.party) continue;
    }

    keep.add(h.apartmentId);
  }

  return data.apartments.filter((a) => keep.has(a.id));
}

export interface MemberRankItem {
  member: Member;
  activeCount: number;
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
    const partyName = item.member.party?.trim() || "무소속";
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
  const totalOwnersCount = memberRanks.filter((m) => m.activeCount > 0).length;

  return {
    currentTerm,
    totalActiveHoldings,
    totalOwnersCount,
    multiOwnersCount: multiOwners.length,
    partyStats,
    topMembersByAsset,
    multiOwners,
    topApartments: aptRanks.slice(0, 10),
  };
}
