import { filterComplexTrades, lawdCode, pickRecentTrade, type Trade } from "./real-price";

function extractDongFromAddress(address: string): string | null {
  const tokens = address.trim().split(/\s+/);
  for (let i = tokens.length - 1; i >= 0; i--) {
    const t = tokens[i] ?? "";
    if (/(?:동[0-9]*가?|읍|면|리)$/u.test(t)) return t;
  }
  return null;
}

/**
 * 주소에서 시·군·구 법정동 코드(5자리)를 안정적으로 추출합니다.
 */
export function normalizeAddressForLawd(address: string): string {
  let s = address.trim().replace(/\s+/g, " ");
  s = s.replace(/([가-힣]+시)([가-힣]+구)/gu, "$1 $2");
  s = s.replace(/([가-힣]+구)\s+\1/gu, "$1");
  s = s.replace(/인천(?:광역시)?\s+남구(?=\s|$)/gu, "인천광역시 미추홀구");
  s = s.replace(/^전북특별자치도\s+/u, "전라북도 ");
  s = s.replace(/^강원특별자치도\s+/u, "강원도 ");
  return s;
}

const DIRECT_LAWD_FALLBACKS: [RegExp, string][] = [
  [/인천(?:광역시)?\s*(?:남구|미추홀구)/u, "28177"],
  [/인천(?:광역시)?\s*서구/u, "28260"],
  [/성남시\s*분당구/u, "41135"],
  [/성남시\s*수정구/u, "41131"],
  [/성남시\s*중원구/u, "41133"],
  [/용인시\s*처인구/u, "41461"],
  [/용인시\s*기흥구/u, "41463"],
  [/용인시\s*수지구/u, "41465"],
  [/고양시\s*덕양구/u, "41281"],
  [/고양시\s*일산동구/u, "41285"],
  [/고양시\s*일산서구/u, "41287"],
  [/안양시\s*만안구/u, "41171"],
  [/안양시\s*동안구/u, "41173"],
  [/수원시\s*장안구/u, "41111"],
  [/수원시\s*권선구/u, "41113"],
  [/수원시\s*팔달구/u, "41115"],
  [/수원시\s*영통구/u, "41117"],
  [/전주시\s*완산구/u, "45111"],
  [/전주시\s*덕진구/u, "45113"],
];

export function resolveLawdCode(address: string, table: Record<string, string>): string | null {
  const direct = lawdCode(address, table);
  if (direct) return direct;

  const normalized = normalizeAddressForLawd(address);
  const byNorm = lawdCode(normalized, table);
  if (byNorm) return byNorm;

  for (const [re, code] of DIRECT_LAWD_FALLBACKS) {
    if (re.test(address) || re.test(normalized)) return code;
  }
  return null;
}

/**
 * 아파트명 브랜드·접두어 표기 통일
 * - 구/동/지번, '마을' 접두어, 'DMC/디엠씨', '휴먼/휴먼시아' 어순 차이까지 정규화
 */
export function canonicalizeBrandName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/^\d+\/\d+\s+/u, "")
    .replace(/^(?:[가-힣]+구\s+)?[가-힣0-9]+(?:동[0-9]*가?|읍|면|리)\s+(?:산\s*)?\d*(?:-\d+)?\s*/u, "")
    .replace(/^(?:dmc|디엠씨)\s*/gi, "")
    .replace(/e[\s\-·_]*편한세상|이[\s\-·_]*편한세상/gu, "e편한세상")
    .replace(/i['’\s\-]*park|아이[\s\-·]*파크/gu, "아이파크")
    .replace(/the\s*#|더[\s\-·]*샾|더[\s\-·]*샵/gu, "더샵")
    .replace(/sk[\s\-·]*view|에스케이[\s\-·]*뷰|sk[\s\-·]*뷰/gu, "sk뷰")
    .replace(/s[\s\-·]*클래스|에스[\s\-·]*클래스/gu, "s클래스")
    .replace(/kcc[\s\-·]*스위첸/gu, "스위첸")
    .replace(/휴먼시아|휴먼/gu, "휴먼")
    .replace(/래미안|raemian/gu, "래미안")
    .replace(/푸르지오|prugio/gu, "푸르지오")
    .replace(/힐스테이트|hillstate/gu, "힐스테이트")
    .replace(/롯데캐슬|castle/gu, "롯데캐슬")
    .replace(/자이|xi/gu, "자이")
    .replace(/아파\s*트/gu, "아파트")
    .replace(/(?:아파트|apt|맨션|타운|빌리지|건물)$/gu, "")
    .replace(/[\s\-·.,'’]/g, "")
    .trim();
}

const KNOWN_BRANDS = [
  "e편한세상",
  "아이파크",
  "더샵",
  "래미안",
  "푸르지오",
  "힐스테이트",
  "롯데캐슬",
  "자이",
  "sk뷰",
  "s클래스",
  "스위첸",
  "한라비발디",
  "코아루",
  "풍림아이원",
  "하늘채",
  "센트레빌",
  "위브",
  "포레나",
  "호반베르디움",
  "우미린",
  "더루벤스",
  "휴먼",
  "현대",
];

function stripDongPrefix(canon: string, dong?: string | null): string {
  if (!dong) return canon;
  const stem = dong.replace(/(?:동[0-9]*가?|읍|면|리)$/u, "");
  if (stem.length >= 2 && canon.startsWith(stem) && canon.length > stem.length + 1) {
    return canon.slice(stem.length);
  }
  return canon;
}

/** '지석마을 진흥더루벤스' -> '진흥더루벤스' 등 마을 접두어 제거 */
function stripVillagePrefix(canon: string): string {
  return canon.replace(/^[가-힣0-9]{2,6}마을(?=[가-힣a-z0-9]{2,})/u, "");
}

/** '휴먼청계마을' <-> '청계마을휴먼' 비교용 핵심 줄기 */
function coreStem(canon: string): string {
  return canon.replace(/마을/gu, "").replace(/휴먼/gu, "");
}

/**
 * 기존 filterComplexTrades로 매칭되지 않는 다양한 단지명 표기 차이를 폭넓게 보완합니다.
 * - 송정현대 <-> 현대
 * - 지석마을 진흥더루벤스 <-> 진흥더루벤스
 * - 휴먼청계마을 <-> 청계마을휴먼시아
 * - 가재울아이파크아파트 <-> DMC가재울아이파크
 * - 방화동이편한세상 / 이편한세상아파트 <-> e편한세상
 */
export function filterComplexTradesEnhanced(
  trades: Trade[],
  aptName: string,
  address?: string,
): Trade[] {
  const base = filterComplexTrades(trades, aptName, address);
  if (base.length > 0) return base;

  const dong = address ? extractDongFromAddress(address) : null;
  const dongStem = dong ? dong.replace(/(?:동[0-9]*가?|읍|면|리)$/u, "") : "";
  const rawCanon = canonicalizeBrandName(aptName);
  const targetCanon = stripDongPrefix(rawCanon, dong);
  const targetNoVillage = stripVillagePrefix(targetCanon);
  const targetCore = coreStem(targetNoVillage);

  if (!targetCanon || targetCanon.length < 2) return [];

  const targetBrand = KNOWN_BRANDS.find((b) => targetCanon.includes(b)) ?? null;

  const matched = trades.filter((t) => {
    const tRaw = canonicalizeBrandName(t.name);
    const tCanon = stripDongPrefix(tRaw, dong);
    const tNoVillage = stripVillagePrefix(tCanon);
    const tCore = coreStem(tNoVillage);
    if (!tCanon) return false;

    // 1) 정규화 이름 완전 일치 / 동·마을 제거 일치
    if (
      tCanon === targetCanon ||
      tNoVillage === targetNoVillage ||
      (targetNoVillage.length >= 3 && tCanon.includes(targetNoVillage)) ||
      (tNoVillage.length >= 3 && targetNoVillage.includes(tCanon))
    ) {
      return true;
    }

    // 2) 휴먼/휴먼시아 + 마을 어순 교차 일치 (예: 휴먼청계마을 <-> 청계마을휴먼시아)
    if (
      targetCanon.includes("휴먼") &&
      tCanon.includes("휴먼") &&
      targetCore.length >= 2 &&
      (tCore === targetCore || tCore.includes(targetCore) || targetCore.includes(tCore))
    ) {
      return true;
    }

    // 3) 포함 관계 (최소 3자 이상)
    if (targetCanon.length >= 3 && (tCanon.includes(targetCanon) || targetCanon.includes(tCanon))) {
      return true;
    }

    // 4) 같은 법정동 내 핵심 브랜드 일치 (예: 방화동 이편한세상 <-> e편한세상, 송정현대 <-> 현대)
    if (targetBrand && tCanon.includes(targetBrand)) {
      if (
        tCanon === targetBrand ||
        targetNoVillage === targetBrand ||
        (dongStem && (tRaw.includes(dongStem) || rawCanon.includes(dongStem)))
      ) {
        return true;
      }
    }

    return false;
  });

  return matched;
}

export function pickRecentTradeEnhanced(
  trades: Trade[],
  aptName: string,
  area: number,
  address?: string,
): Trade | null {
  const base = pickRecentTrade(trades, aptName, area, address);
  if (base) return base;

  const complexTrades = filterComplexTradesEnhanced(trades, aptName, address);
  if (complexTrades.length === 0) return null;

  // 전용면적 ±15㎡ 이내 최신 거래 우선, 없으면 단지 전체 최신 거래
  const byArea = complexTrades.filter((t) => Math.abs(t.area - area) <= 15);
  const pool = byArea.length > 0 ? byArea : complexTrades;
  return pool.reduce((best, cur) => (cur.date > best.date ? cur : best));
}
