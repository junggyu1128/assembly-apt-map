// 국토교통부 실거래가 자료를 다루는 순수 함수 모음. 네트워크·DB는 여기서 쓰지 않습니다.

export interface Trade {
  name: string;
  /** 법정동명 (예: "압구정동", "서현동") */
  dong?: string;
  /** 전용면적(㎡) */
  area: number;
  /** 거래금액 (만원) */
  price: number;
  /** 계약일 YYYY-MM-DD */
  date: string;
  /** 층 */
  floor?: number | null;
}

/** 주소 첫 단어(시·도) -> 시·군·구 코드 앞 2자리 */
const SIDO_PREFIX: [RegExp, string][] = [
  [/^서울/, "11"],
  [/^부산/, "26"],
  [/^대구/, "27"],
  [/^인천/, "28"],
  [/^대전/, "30"],
  [/^울산/, "31"],
  [/^세종/, "36"],
  [/^경기/, "41"],
  [/^(충북|충청북)/, "43"],
  [/^(충남|충청남)/, "44"],
  [/^(경북|경상북)/, "47"],
  [/^(경남|경상남)/, "48"],
  [/^제주/, "50"],
  [/^강원/, "51"],
  [/^(전북|전라북)/, "52"],
  [/^(광주|전남|전라남)/, "12"],
];

/** "서울 서초구 신반포로 270" -> "11650". 찾지 못하면 null */
export function lawdCode(address: string, table: Record<string, string>): string | null {
  const tokens = address.trim().split(/\s+/);
  const sido = tokens[0];
  if (!sido) return null;
  const prefix = SIDO_PREFIX.find(([re]) => re.test(sido))?.[1];
  if (!prefix) return null;
  if (prefix === "36") return "36110";
  const first = tokens[1];
  const second = tokens[2];
  if (!first) return null;
  if (second && /[구군]$/.test(second)) {
    const withGu = table[`${prefix} ${first} ${second}`];
    if (withGu) return withGu;
  }
  return table[`${prefix} ${first}`] ?? null;
}

/** 주소에서 법정동/읍/면/리 추출 (예: "서울특별시 강남구 압구정동" -> "압구정동") */
export function extractDongFromAddress(address: string): string | null {
  const tokens = address.trim().split(/\s+/);
  for (let i = tokens.length - 1; i >= 1; i--) {
    const t = tokens[i] ?? "";
    if (/(?:동[0-9]*가?|읍|면|리)$/u.test(t)) return t;
  }
  return null;
}

/** 이번 달을 포함한 최근 N개월 (한국 시간 기준), 최신순 */
export function recentMonths(now: Date, count = 3): string[] {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const out: string[] = [];
  let y = kst.getUTCFullYear();
  let m = kst.getUTCMonth() + 1;
  for (let i = 0; i < count; i++) {
    out.push(`${y}${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

function tag(xml: string, name: string): string {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return (m?.[1] ?? "")
    .trim()
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

export class TradeApiError extends Error {}

/** XML 응답 -> 거래 목록. 해제(취소)된 거래는 뺍니다. */
export function parseTrades(xml: string): { trades: Trade[]; totalCount: number } {
  const code = tag(xml, "resultCode");
  if (!/^0+$/.test(code)) {
    const reason = tag(xml, "returnAuthMsg") || tag(xml, "resultMsg") || tag(xml, "errMsg");
    throw new TradeApiError(reason || "알 수 없는 응답");
  }
  const trades: Trade[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = m[1] ?? "";
    if (tag(item, "cdealType") || tag(item, "cdealDay")) continue;
    const price = Number(tag(item, "dealAmount").replace(/,/g, ""));
    const area = Number(tag(item, "excluUseAr"));
    const y = tag(item, "dealYear");
    const mo = tag(item, "dealMonth");
    const d = tag(item, "dealDay");
    const name = tag(item, "aptNm");
    const dong = tag(item, "umdNm");
    const floorRaw = Number(tag(item, "floor"));
    const floor = Number.isFinite(floorRaw) && floorRaw !== 0 ? floorRaw : null;
    if (!name || !Number.isFinite(price) || price <= 0 || !Number.isFinite(area) || !y || !mo || !d) continue;
    trades.push({
      name,
      ...(dong ? { dong } : {}),
      area,
      price,
      date: `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`,
      floor,
    });
  }
  return { trades, totalCount: Number(tag(xml, "totalCount")) || trades.length };
}

function normalizeName(name: string): string {
  return name
    .replace(/\([^)]*\)/g, "")
    .replace(/아파트/g, "")
    .replace(/[\s\-·.,]/g, "")
    .toLowerCase();
}

function bigrams(s: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
}

/** 아파트명 유사도 0~1. 같으면 1, 한쪽이 다른 쪽을 포함하면 0.7 이상 */
export function nameSimilarity(a: string, b: string): number {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length >= 2 && long.includes(short)) return 0.7 + 0.3 * (short.length / long.length);
  const bx = bigrams(x);
  const by = bigrams(y);
  if (bx.length === 0 || by.length === 0) return 0;
  const pool = new Map<string, number>();
  for (const g of bx) pool.set(g, (pool.get(g) ?? 0) + 1);
  let hit = 0;
  for (const g of by) {
    const n = pool.get(g) ?? 0;
    if (n > 0) {
      hit += 1;
      pool.set(g, n - 1);
    }
  }
  return ((2 * hit) / (bx.length + by.length)) * 0.69;
}

const MIN_NAME_SIMILARITY = 0.5;

/**
 * 주소의 법정동과 단지명으로 해당 단지의 모든 거래 내역을 정확히 필터링합니다.
 * - 같은 시·군·구 안에 동명이인 단지("한양아파트"가 압구정동·논현동·삼성동에 각각 존재)가 있을 때
 *   주소의 법정동(umdNm)과 일치하는 거래를 우선 선택합니다.
 */
export function filterComplexTrades(trades: Trade[], name: string, address?: string): Trade[] {
  const targetDong = address ? extractDongFromAddress(address) : null;
  let pool = trades;

  if (targetDong) {
    const sameDong = trades.filter((t) => !t.dong || t.dong.replace(/\s+/g, "") === targetDong.replace(/\s+/g, ""));
    if (sameDong.length > 0) {
      pool = sameDong;
    }
  }

  const scored = pool
    .map((t) => ({ t, score: nameSimilarity(name, t.name) }))
    .filter((s) => s.score >= MIN_NAME_SIMILARITY);

  if (scored.length === 0) return [];
  const best = Math.max(...scored.map((s) => s.score));
  return scored.filter((s) => s.score >= best - 0.12).map((s) => s.t);
}

/**
 * 아파트명이 가장 비슷한 단지의 거래 중 전용면적이 가장 가까운 것들을 고르고,
 * 그중 가장 최근 거래를 돌려줍니다.
 * - 다른 평형의 실거래가가 잘못 매칭되지 않도록 전용면적 차이가 ±15㎡ 이내인 거래만 허용합니다.
 */
export function pickRecentTrade(trades: Trade[], name: string, area: number, address?: string): Trade | null {
  const sameComplex = filterComplexTrades(trades, name, address);
  if (sameComplex.length === 0) return null;

  const closest = Math.min(...sameComplex.map((t) => Math.abs(t.area - area)));
  // 해당 평형(±15㎡ 이내)의 실거래가만 인정해 30평대에 60평대 가격이 매칭되는 왜곡을 막습니다.
  if (closest > 15) return null;

  const sameSize = sameComplex.filter((t) => Math.abs(t.area - area) <= closest + 1.0);
  sameSize.sort((a, b) => b.date.localeCompare(a.date));
  return sameSize[0] ?? null;
}
