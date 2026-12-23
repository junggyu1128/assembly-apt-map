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
  // 2026년 2월 1일 신설 화성시 4개 일반구 (만세구·효행구·병점구·동탄구)
  [/화성시\s*만세구/u, "41591"],
  [/화성시\s*효행구/u, "41593"],
  [/화성시\s*병점구/u, "41595"],
  [/화성시\s*동탄구/u, "41597"],
];

// 화성시 구 미기재 주소(예: 경기도 화성시 향남읍)용 다중 코드 후보
const HWASEONG_ALL_CODES = ["41590", "41591", "41593", "41595", "41597"];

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
 * 2026년 행정구역 개편 지역(화성시 등)은 기존 코드와 신설 구 코드를 함께 반환합니다.
 */
export function resolveLawdCodes(address: string, table: Record<string, string>): string[] {
  const normalized = normalizeAddressForLawd(address);
  if (/화성시/u.test(normalized)) {
    const specific = DIRECT_LAWD_FALLBACKS.find(
      ([re]) => re.source.startsWith("화성시") && re.test(normalized),
    );
    if (specific) return [specific[1], "41590"];
    return [...HWASEONG_ALL_CODES];
  }
  const single = resolveLawdCode(address, table);
  return single ? [single] : [];
}

/** 공백 없이 붙은 읍/면/리 접두어 제거 (예: 행정리향남... -> 향남..., 삼계리삼계3주공 -> 삼계3주공) */
function stripGluedRiPrefix(name: string): string {
  const knownGlued = [
    /^행정리(?=[가-힣])/u,
    /^삼계리(?=[가-힣])/u,
    /^하귀[0-9]*리(?=[가-힣])/u,
    /^양근리(?=[가-힣])/u,
    /^오관리(?=[가-힣])/u,
    /^내각리(?=[가-힣])/u,
    /^문정리(?=[가-힣])/u,
    /^용포리(?=[가-힣])/u,
    /^거두리(?=[가-힣])/u,
    /^유강리(?=[가-힣])/u,
    /^영천리(?=[가-힣])/u,
    /^대동리(?=[가-힣])/u,
    /^보성리(?=[가-힣])/u,
    /^본리리(?=[가-힣])/u,
    /^동부리(?=[가-힣])/u,
    /^지산리(?=[가-힣])/u,
    /^성남리(?=[가-힣])/u,
    /^중리리(?=[가-힣])/u,
    /^죽곡리(?=[가-힣])/u,
    /^신계리(?=[가-힣])/u,
    /^만정리(?=[가-힣])/u,
    /^구교리(?=[가-힣])/u,
    /^횡계리(?=[가-힣])/u,
    /^천상리(?=[가-힣])/u,
    /^장사리(?=[가-힣])/u,
    /^매주리(?=[가-힣])/u,
    /^호계리(?=[가-힣])/u,
    /^천전리(?=[가-힣])/u,
    /^고암리(?=[가-힣])/u,
    /^상림리(?=[가-힣])/u,
    /^금곡리(?=[가-힣])/u,
    /^명곡리(?=[가-힣])/u,
    /^장동리(?=[가-힣])/u,
    /^덕소리(?=[가-힣])/u,
    /^둔산리(?=[가-힣])/u,
    /^매곡리(?=[가-힣])/u,
    /^승두리(?=[가-힣])/u,
  ];
  let s = name;
  for (const re of knownGlued) {
    s = s.replace(re, "");
  }
  return s;
}

/**
 * 아파트명 브랜드·접두어·오타 표기 통일
 */
export function canonicalizeBrandName(name: string): string {
  let s = name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/^\d+\/\d+\s+/u, "")
    .replace(/^(?:[가-힣]+구\s+)?[가-힣0-9]+(?:동[0-9]*가?|읍|면|리)\s+(?:산\s*)?\d*(?:-\d+)?\s*/u, "")
    .replace(/^산\s+/u, "");
  s = stripGluedRiPrefix(s);
  return s
    .replace(/^(?:dmc|디엠씨)\s*/gi, "")
    .replace(/일상요진/gu, "일산요진")
    .replace(/신영동현대/gu, "신영통현대")
    .replace(/엘에이치/gu, "lh")
    .replace(/e[\s\-·_]*편한세상|이[\s\-·_]*편한세상/gu, "e편한세상")
    .replace(/i['’\s\-]*park|아이[\s\-·]*파크/gu, "아이파크")
    .replace(/포스코\s*더\s*[#샵샾]/gu, "더샵")
    .replace(/the\s*#|더[\s\-·]*샾|더[\s\-·]*삽|더[\s\-·]*샵/gu, "더샵")
    .replace(/sk[\s\-·]*view|에스케이[\s\-·]*뷰|sk[\s\-·]*뷰/gu, "sk뷰")
    .replace(/s[\s\-·]*class|s[\s\-·]*클래스|에스[\s\-·]*클래스/gu, "s클래스")
    .replace(/kcc[\s\-·]*스위첸/gu, "스위첸")
    .replace(/휴먼시아|휴먼/gu, "휴먼")
    .replace(/래미안|raemian/gu, "래미안")
    .replace(/푸르지오|prugio/gu, "푸르지오")
    .replace(/힐스테이트|hillstate/gu, "힐스테이트")
    .replace(/롯데캐슬|castle/gu, "롯데캐슬")
    .replace(/자이|xi/gu, "자이")
    .replace(/멘션/gu, "맨션")
    .replace(/아파\s*트/gu, "아파트")
    .replace(/(?:아파트|apt|타운|빌리지|건물)$/gu, "")
    .replace(/[\s\-·.,'’]/g, "")
    .trim();
}

// 실거래 표기와 완전히 다른 별칭 매핑
const COMPLEX_ALIASES: Record<string, string[]> = {
  "구현대": ["현대1차", "현대2차", "현대1", "현대2"],
  "sk": ["sk북한산시티"],
};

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
  "신명스카이뷰",
  "스카이뷰",
  "휴먼",
  "현대",
  "우성",
  "한양",
  "주공",
  "부영",
  "두산",
  "청구",
  "뉴웰시티",
  "요진와이시티",
];

function stripDongPrefix(canon: string, dong?: string | null): string {
  if (!dong) return canon;
  const stem = dong.replace(/(?:동[0-9]*가?|읍|면|리)$/u, "");
  if (stem.length >= 2 && canon.startsWith(stem) && canon.length > stem.length + 1) {
    return canon.slice(stem.length);
  }
  return canon;
}

function stripVillagePrefix(canon: string): string {
  return canon.replace(/^[가-힣0-9]{2,6}마을(?=[가-힣a-z0-9]{2,})/u, "");
}

function coreStem(canon: string): string {
  return canon.replace(/마을/gu, "").replace(/휴먼/gu, "");
}

function charBigrams(s: string): Set<string> {
  const out = new Set<string>();
  if (s.length < 2) {
    if (s.length === 1) out.add(s);
    return out;
  }
  for (let i = 0; i < s.length - 1; i++) {
    out.add(s.slice(i, i + 2));
  }
  return out;
}

function bigramJaccard(a: string, b: string): number {
  if (!a || !b) return 0;
  const ba = charBigrams(a);
  const bb = charBigrams(b);
  let inter = 0;
  for (const g of ba) {
    if (bb.has(g)) inter += 1;
  }
  const union = ba.size + bb.size - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * 3단계 실거래가 매칭:
 * 1차: 기존 filterComplexTrades() 정확 매칭
 * 2차: 정규화(공백 없는 리 접두어, 산, 오타, 별칭, 브랜드/마을/휴먼시아) 매칭
 * 3차: 같은 법정동(또는 후보 거래) 내 2-gram Jaccard 유사도 매칭 (>= 0.45)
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

  const aliases = COMPLEX_ALIASES[targetCanon] ?? COMPLEX_ALIASES[rawCanon] ?? [];
  const targetBrand = KNOWN_BRANDS.find((b) => targetCanon.includes(b)) ?? null;

  // 2차: 규칙 기반 정규화 매칭
  const matched = trades.filter((t) => {
    const tRaw = canonicalizeBrandName(t.name);
    const tCanon = stripDongPrefix(tRaw, dong);
    const tNoVillage = stripVillagePrefix(tCanon);
    const tCore = coreStem(tNoVillage);
    if (!tCanon) return false;

    if (aliases.some((al) => tCanon === al || tCanon.startsWith(al))) {
      return true;
    }

    if (
      tCanon === targetCanon ||
      tNoVillage === targetNoVillage ||
      (targetNoVillage.length >= 3 && tCanon.includes(targetNoVillage)) ||
      (tNoVillage.length >= 3 && targetNoVillage.includes(tCanon))
    ) {
      return true;
    }

    if (
      targetCanon.includes("휴먼") &&
      tCanon.includes("휴먼") &&
      targetCore.length >= 2 &&
      (tCore === targetCore || tCore.includes(targetCore) || targetCore.includes(tCore))
    ) {
      return true;
    }

    if (targetCanon.length >= 3 && (tCanon.includes(targetCanon) || targetCanon.includes(tCanon))) {
      return true;
    }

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

  if (matched.length > 0) return matched;

  // 3차: 2-gram 유사도 매칭 (최고 유사도 단지가 0.45 이상이면 동일 단지로 간주)
  let bestTradeName = "";
  let bestScore = 0;
  const checkedNames = new Map<string, number>();

  for (const t of trades) {
    if (checkedNames.has(t.name)) continue;
    const tCanon = stripDongPrefix(canonicalizeBrandName(t.name), dong);
    const tNoVillage = stripVillagePrefix(tCanon);
    const score = Math.max(
      bigramJaccard(targetCanon, tCanon),
      bigramJaccard(targetNoVillage, tNoVillage),
    );
    checkedNames.set(t.name, score);
    if (score > bestScore) {
      bestScore = score;
      bestTradeName = t.name;
    }
  }

  if (bestScore >= 0.45 && bestTradeName) {
    const bestCanon = canonicalizeBrandName(bestTradeName);
    return trades.filter((t) => canonicalizeBrandName(t.name) === bestCanon);
  }

  return [];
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
