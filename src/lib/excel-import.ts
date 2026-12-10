/** Excel(.xlsx) 시트를 CSV와 같은 글자 표로 바꿉니다. 검증은 csv-import.ts의 parseImportTable이 합니다. */

export function isExcelFile(name: string): boolean {
  return /\.xlsx$/i.test(name);
}

export function isLegacyExcelFile(name: string): boolean {
  return /\.xls$/i.test(name);
}

/** 날짜 셀은 2026-03-27, 숫자 셀은 숫자 글자, 빈 셀은 빈 글자로 바꿉니다. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  }
  if (typeof value === "number") return Number.isFinite(value) ? String(Number(value.toFixed(8))) : "";
  return String(value);
}

export function sheetToTable(sheet: readonly (readonly unknown[])[]): string[][] {
  return sheet.map((row) => row.map(cellText));
}

/** 첫 번째 시트를 읽습니다. 읽기 도구는 파일을 고른 순간에만 불러옵니다. */
export async function readExcelTable(buffer: ArrayBuffer): Promise<string[][]> {
  const { readSheet } = await import("read-excel-file/universal");
  return sheetToTable(await readSheet(new Uint8Array(buffer)));
}
