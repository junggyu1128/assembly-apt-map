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
 * - 구(舊) 행정구역명 보정: 인천광역시 남구 -> 인천광역시 미추홀구 (28177)
 * - 시+구 붙여쓰기 보정: 성남시분당구 -> 성남시 분당구, 전주시완산구 -> 전주시 완산구 등
 * - 중복 구 표기 보정: 안양시만안구 만안구 -> 안양시 만안구
 * - 인천광역시 서구 (28260) 등 코드표 누락 대비 직접 폴백
 */
export function normalizeAddressForLawd(address: string): string {
  let s = address.trim().replace(/\s+/g, " ");
  // 1) 시+구 붙여쓰기 분리 (예: 성남시분당구 -> 성남시 분당구, 고양시일산서구 -> 고양시 일산서구)
  s = s.replace(/([가-힣]+시)([가-힣]+구)/gu, "$1 $2");
  // 2) 연속 중복된 구 이름 제거 (예: 안양시 만안구 만안구 -> 안양시 만안구)
  s = s.replace(/([가-힣]+구)\s+\1/gu, "$1");
  // 3) 구 행정구역명 보정 (인천 남구 -> 미추홀구)
  s = s.replace(/인천(?:광역시)?\s+남구(?=\s|$)/gu, "인천광역시 미추홀구");
  // 4) 특별자치도 약칭/정식명 보정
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
 * 아파트명 브랜드 표기 통일 (예: 청구이편한세상 <-> 신당동 e편한세상 / 청구e편한세상)
 */
export function canonicalizeBrandName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/^(?:[가-힣]+구\s+)?[가-힣0-9]+(?:동[0-9]*가?|읍|면|리)\s+(?:산\s*)?\d*(?:-\d+)?\s*/u, "")
    .replace(/e[\s\-·_]*편한세상|이[\s\-·_]*편한세상/gu, "e편한세상")
    .replace(/i['’\s\-]*park|아이[\s\-·]*파크/gu, "아이파크")
    .replace(/the\s*#|더[\s\-·]*샾|더[\s\-·]*샵/gu, "더샵")
    .replace(/sk[\s\-·]*view|에스케이[\s\-·]*뷰|sk[\s\-·]*뷰/gu, "sk뷰")
    .replace(/s[\s\-·]*클래스|에스[\s\-·]*클래스/gu, "s클래스")
    .replace(/kcc[\s\-·]*스위첸/gu, "스위첸")
    .replace(/래미안|raemian/gu, "래미안")
    .replace(/푸르지오|prugio/gu, "푸르지오")
    .replace(/힐스테이트|hillstate/gu, "힐스테이트")
    .replace(/롯데캐슬|castle/gu, "롯데캐슬")
    .replace(/자이|xi/gu, "자이")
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
];

function stripDongPrefix(canon: string, dong?: string | null): string {
  if (!dong) return canon;
  const stem = dong.replace(/(?:동[0-9]*가?|읍|면|리)$/u, "");
  if (stem.length >= 2 && canon.startsWith(stem) && canon.length > stem.length + 1) {
    return canon.slice(stem.length);
  }
  return canon;
}

/**
 * 기존 filterComplexTrades로 매칭되지 않는 브랜드 표기 차이(이편한세상 vs e편한세상 등)를
 * 보완해 동일 법정동 내 실거래가를 폭넓게 매칭합니다.
 */
export function filterComplexTradesEnhanced(
  trades: Trade[],
  aptName: string,
  address?: string,
): Trade[] {
  const base = filterComplexTrades(trades, aptName, address);
  if (base.length > 0) return base;

  const dong = address ? extractDongFromAddress(address) : null;
  const targetCanon = stripDongPrefix(canonicalizeBrandName(aptName), dong);
  if (!targetCanon || targetCanon.length < 2) return [];

  const targetBrand = KNOWN_BRANDS.find((b) => targetCanon.includes(b)) ?? null;

  const matched = trades.filter((t) => {
    const tCanon = stripDongPrefix(canonicalizeBrandName(t.name), dong);
    if (!tCanon) return false;
    if (tCanon === targetCanon) return true;
    if (targetCanon.length >= 3 && (tCanon.includes(targetCanon) || targetCanon.includes(tCanon))) {
      return true;
    }
    // 같은 시·군·구(또는 동)에서 핵심 브랜드(예: e편한세상)가 동일하고 이름 길이가 유사한 경우
    if (targetBrand && tCanon.includes(targetBrand)) {
      // 동 이름이 거래 단지명에 포함되거나(예: 신당 e편한세상), 브랜드만 남은 경우 매칭
      const dongStem = dong ? dong.replace(/(?:동[0-9]*가?|읍|면|리)$/u, "") : "";
      if (tCanon === targetBrand || (dongStem && tCanon.includes(dongStem))) {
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
