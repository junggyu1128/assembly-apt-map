import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseImportTable } from "@/lib/csv-import";
import { cellText, isExcelFile, isLegacyExcelFile, readExcelTable } from "@/lib/excel-import";

function fixture(): ArrayBuffer {
  const bytes = new Uint8Array(readFileSync("src/test/fixtures/holdings.xlsx"));
  return bytes.buffer;
}

describe("Excel 업로드", () => {
  it("Excel 파일의 숫자·날짜 셀을 CSV와 같은 내역으로 읽는다", async () => {
    const { rows } = parseImportTable(await readExcelTable(fixture()));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      memberName: "김국회",
      terms: [22],
      apartmentName: "반포자이",
      area: 84.9,
      status: "보유",
      price: 24,
      date: "2026-03-27",
      lat: 37.5089,
      lng: 127.0128,
    });
    expect(rows[1]).toMatchObject({
      memberName: "이의원",
      terms: [21, 22],
      area: 94.5,
      price: 28,
      date: "2026-03-27",
      lat: null,
    });
  });

  it("Excel이 21,22를 숫자 2122로 바꿔 버린 줄은 저장하지 않고 알려준다", async () => {
    const { rows, errors } = parseImportTable(await readExcelTable(fixture()));
    expect(rows.map((r) => r.memberName)).not.toContain("박정치");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.line).toBe(5);
    expect(errors[0]?.message).toContain("대수");
  });

  it("날짜 셀은 2026-03-27 형식 글자로 바꾼다", () => {
    expect(cellText(new Date(Date.UTC(2026, 2, 27)))).toBe("2026-03-27");
    expect(cellText(null)).toBe("");
    expect(cellText(18.5)).toBe("18.5");
  });

  it(".xlsx만 Excel로 읽고 .xls는 따로 안내한다", () => {
    expect(isExcelFile("자료.XLSX")).toBe(true);
    expect(isExcelFile("자료.csv")).toBe(false);
    expect(isLegacyExcelFile("자료.xls")).toBe(true);
    expect(isLegacyExcelFile("자료.xlsx")).toBe(false);
  });
});
