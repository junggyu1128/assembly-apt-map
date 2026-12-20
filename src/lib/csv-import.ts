import type { HoldingStatus } from "@/data/holdings";

/** CSV 한 줄 = 보유/매도 내역 1건 */
export interface ImportRow {
  line: number;
  memberName: string;
  party: string;
  terms: number[];
  apartmentName: string;
  address: string;
  area: number;
  ownership: string;
  status: HoldingStatus;
  price: number;
  date: string;
  lat: number | null;
  lng: number | null;
}

export interface ImportError {
  line: number;
  message: string;
}

export const CSV_COLUMNS = [
  "의원명",
  "정당",
  "대수",
  "아파트명",
  "주소",
  "전용면적",
  "소유형태",
  "상태",
  "취득가액",
  "기준일",
  "위도",
  "경도",
] as const;
type Column = (typeof CSV_COLUMNS)[number];
const OPTIONAL: ReadonlySet<Column> = new Set<Column>(["위도", "경도"]);

const ALIASES: Record<string, Column> = {
  이름: "의원명",
  국회의원: "의원명",
  의원: "의원명",
  아파트: "아파트명",
  면적: "전용면적",
  가격: "취득가액",
  가액: "취득가액",
  기준일자: "기준일",
};

export const CSV_TEMPLATE = [
  CSV_COLUMNS.join(","),
  '김국회,A당,22,반포자이,서울 서초구 신반포로 270,84.9,본인,보유,24,2026-03-27,37.5089,127.0128',
  '이의원,B당,"21,22",래미안대치팰리스,서울 강남구 삼성로51길 37,94.5,부부공동명의(50%),보유,28,2026-03-27,,',
].join("\r\n");

/** 엑셀에서 저장한 CSV는 UTF-8이 아닐 수 있어(EUC-KR) 둘 다 읽습니다. */
export function decodeCsv(buffer: ArrayBuffer): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    text = new TextDecoder("euc-kr").decode(buffer);
  }
  return text.replace(/^\uFEFF/, "");
}

/** 따옴표("..")와 줄바꿈을 지원하는 CSV 파서 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function clean(value: string | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function headerColumn(raw: string): Column | undefined {
  const key = raw.replace(/\(.*?\)/g, "").replace(/\s+/g, "");
  if ((CSV_COLUMNS as readonly string[]).includes(key)) return key as Column;
  return ALIASES[key];
}

/** "24억", "18.5", "24억 5,000만" -> 억원 단위 숫자 */
export function parsePrice(raw: string): number | null {
  const s = raw.replace(/[\s,원]/g, "");
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return n > 0 && n <= 10000 ? n : null;
  }
  const m = /^(?:(\d+(?:\.\d+)?)억)?(?:(\d+(?:\.\d+)?)만)?$/.exec(s);
  if (!m || (m[1] === undefined && m[2] === undefined)) return null;
  const total = Number(m[1] ?? 0) + Number(m[2] ?? 0) / 10000;
  return total > 0 ? Number(total.toFixed(4)) : null;
}

/** "2026-03-27", "2026.3.27", "2026/03/27" -> "2026-03-27" */
export function parseDate(raw: string): string | null {
  const m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})\.?$/.exec(raw.replace(/\s+/g, ""));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function parseNumber(raw: string): number | null {
  const s = raw.replace(/[\s,㎡]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

export function holdingKey(r: Pick<ImportRow, "memberName" | "apartmentName" | "address" | "date">): string {
  return [r.memberName, r.apartmentName, r.address, r.date].join("\u0001");
}

export interface ImportParseResult {
  rows: ImportRow[];
  errors: ImportError[];
}

/** CSV 글자를 검증된 행 목록과 오류 목록으로 바꿉니다. */
export function parseImport(text: string): ImportParseResult {
  return parseImportTable(parseCsv(text));
}

/** 표(첫 줄 = 열 이름)를 검증합니다. CSV와 Excel이 함께 씁니다. 같은 의원·아파트·기준일이 겹치면 아래 줄이 이깁니다. */
export function parseImportTable(cells: string[][]): ImportParseResult {
  // 빈 줄은 건너뛰되, 오류에 보여 줄 줄 번호는 원래 파일 기준으로 둡니다.
  const table = cells
    .map((r, i) => ({ cells: r, line: i + 1 }))
    .filter((r) => r.cells.some((c) => c.trim() !== ""));
  const header = table[0]?.cells;
  if (!header) return { rows: [], errors: [{ line: 1, message: "파일이 비어 있습니다." }] };

  const index = new Map<Column, number>();
  header.forEach((h, i) => {
    const col = headerColumn(h);
    if (col && !index.has(col)) index.set(col, i);
  });
  const missing = CSV_COLUMNS.filter((c) => !OPTIONAL.has(c) && !index.has(c));
  if (missing.length > 0) {
    return {
      rows: [],
      errors: [{ line: 1, message: `첫 줄에 다음 열 이름이 필요합니다: ${missing.join(", ")}` }],
    };
  }

  const errors: ImportError[] = [];
  const byKey = new Map<string, ImportRow>();

  table.slice(1).forEach(({ cells, line }) => {
    const get = (c: Column) => {
      const at = index.get(c);
      return at === undefined ? "" : clean(cells[at]);
    };
    const problems: string[] = [];

    const memberName = get("의원명").replace(/\s+/g, "");
    if (!memberName) problems.push("의원명이 비어 있습니다");
    const apartmentName = get("아파트명");
    if (!apartmentName) problems.push("아파트명이 비어 있습니다");
    const address = get("주소");
    if (!address) problems.push("주소가 비어 있습니다");

    const terms = [...new Set((get("대수").match(/\d+/g) ?? []).map(Number))].sort((a, b) => a - b);
    if (terms.length === 0) problems.push("대수는 숫자로 적어 주세요 (예: 22 또는 \"21,22\")");
    else if (terms.some((t) => t < 1 || t > 99)) {
      problems.push("대수가 올바르지 않습니다 (Excel에서는 여러 대수를 21대,22대처럼 적어 주세요)");
    }

    const area = parseNumber(get("전용면적"));
    if (area === null || area <= 0) problems.push("전용면적은 숫자로 적어 주세요 (예: 84.9)");

    const rawStatus = get("상태");
    const status = rawStatus === "퇴직시보유" ? "퇴직 시 보유" : rawStatus;
    if (status !== "보유" && status !== "매도" && status !== "퇴직 시 보유") {
      problems.push("상태는 보유, 매도, 퇴직 시 보유만 가능합니다");
    }

    const price = parsePrice(get("취득가액"));
    if (price === null) problems.push("취득가액은 억 단위로 적어 주세요 (예: 24 또는 18.5억)");

    const date = parseDate(get("기준일"));
    if (date === null) problems.push("기준일은 2026-03-27 형식으로 적어 주세요");

    const latRaw = get("위도");
    const lngRaw = get("경도");
    let lat: number | null = null;
    let lng: number | null = null;
    if (latRaw || lngRaw) {
      lat = parseNumber(latRaw);
      lng = parseNumber(lngRaw);
      if (lat === null || lng === null || lat < 33 || lat > 39 || lng < 124 || lng > 132) {
        problems.push("위도·경도가 올바르지 않습니다 (둘 다 비우면 주소로 자동으로 찾습니다)");
      }
    }

    if (problems.length > 0 || area === null || price === null || date === null) {
      errors.push({ line, message: problems.join(", ") });
      return;
    }
    const row: ImportRow = {
      line,
      memberName,
      party: get("정당"),
      terms,
      apartmentName,
      address,
      area,
      ownership: get("소유형태"),
      status: status as HoldingStatus,
      price,
      date,
      lat,
      lng,
    };
    byKey.set(holdingKey(row), row);
  });

  return { rows: [...byKey.values()], errors };
}
