import { describe, expect, it } from "vitest";
import { CSV_TEMPLATE, decodeCsv, parseImport, parsePrice } from "@/lib/csv-import";
import { planImport } from "@/lib/import-holdings";
import { sampleData } from "./fixtures";

const HEADER = "의원명,정당,대수,아파트명,주소,전용면적,소유형태,상태,신고가액,기준일,위도,경도";

describe("CSV 업로드", () => {
  it("처음 주신 샘플 형식의 한 줄을 내역 1건으로 읽는다", () => {
    const { rows, errors } = parseImport(
      `${HEADER}\n이의원,B당,"21,22",래미안대치팰리스,서울 강남구 삼성로51길 37,94.5㎡,부부공동명의(50%),보유,28억,2026-03-27,,`,
    );
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      memberName: "이의원",
      party: "B당",
      terms: [21, 22],
      apartmentName: "래미안대치팰리스",
      address: "서울 강남구 삼성로51길 37",
      area: 94.5,
      ownership: "부부공동명의(50%)",
      status: "보유",
      price: 28,
      date: "2026-03-27",
      lat: null,
      lng: null,
    });
  });

  it("신고가액을 억 단위로 읽는다", () => {
    expect(parsePrice("24")).toBe(24);
    expect(parsePrice("18.5억")).toBe(18.5);
    expect(parsePrice("24억 5,000만")).toBe(24.5);
    expect(parsePrice("2400000000")).toBeNull();
    expect(parsePrice("비쌈")).toBeNull();
  });

  it("상태가 보유/매도가 아니거나 날짜가 틀린 줄은 줄 번호와 함께 제외한다", () => {
    const { rows, errors } = parseImport(
      [
        HEADER,
        "김국회,A당,22,반포자이,서울 서초구 신반포로 270,84.9,본인,보유,24,2026-03-27,37.5089,127.0128",
        "박정치,A당,22,마포래미안푸르지오,서울 마포구 마포대로 195,84.6,배우자,전세,18.5,2025-02-30,,",
      ].join("\r\n"),
    );
    expect(rows.map((r) => r.memberName)).toEqual(["김국회"]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.line).toBe(3);
    expect(errors[0]?.message).toContain("보유 또는 매도");
    expect(errors[0]?.message).toContain("기준일");
  });

  it("같은 의원·아파트·기준일이 두 번 나오면 아래 줄 값으로 수정한다", () => {
    const line = (price: string) =>
      `김국회,A당,22,반포자이,서울 서초구 신반포로 270,84.9,본인,보유,${price},2026-03-27,,`;
    const { rows } = parseImport([HEADER, line("24"), line("26")].join("\n"));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.price).toBe(26);
  });

  it("필수 열 이름이 없으면 어떤 열이 빠졌는지 알려준다", () => {
    const { rows, errors } = parseImport("의원명,정당\n김국회,A당");
    expect(rows).toEqual([]);
    expect(errors[0]?.message).toContain("아파트명");
  });

  it("양식 파일은 오류 없이 읽힌다", () => {
    const { rows, errors } = parseImport(CSV_TEMPLATE);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(2);
  });

  it("엑셀에서 저장한 EUC-KR 파일도 읽는다", () => {
    // "의원명" in EUC-KR
    const bytes = new Uint8Array([0xc0, 0xc7, 0xbf, 0xf8, 0xb8, 0xed]);
    expect(decodeCsv(bytes.buffer)).toBe("의원명");
  });
});

describe("위치 정하기", () => {
  const csv = (extra: string) =>
    parseImport(`${HEADER}\n${extra}`).rows;

  it("위도·경도가 비어 있으면 이미 저장된 아파트 위치를 쓴다", async () => {
    const rows = csv("최신인,C당,22,반포자이,서울 서초구 신반포로 270,59.9,본인,보유,20,2026-03-27,,");
    const plan = await planImport(rows, sampleData.apartments, async () => null);
    expect(plan.errors).toEqual([]);
    expect(plan.apartments[0]).toMatchObject({ lat: 37.5089, lng: 127.0128 });
  });

  it("새 아파트는 주소로 위치를 찾고, 못 찾으면 그 줄을 제외한다", async () => {
    const rows = csv(
      [
        "최신인,C당,22,새아파트,서울 송파구 올림픽로 1,59.9,본인,보유,20,2026-03-27,,",
        "최신인,C당,22,없는아파트,없는 주소,59.9,본인,보유,20,2026-03-27,,",
      ].join("\n"),
    );
    const plan = await planImport(rows, [], async (address) =>
      address.includes("송파구") ? { lat: 37.51, lng: 127.1 } : null,
    );
    expect(plan.apartments).toEqual([
      { name: "새아파트", address: "서울 송파구 올림픽로 1", lat: 37.51, lng: 127.1 },
    ]);
    expect(plan.errors.map((e) => e.line)).toEqual([3]);
    expect(plan.rows).toHaveLength(1);
  });
});

describe("위치 찾기 진행 상태", () => {
  it("줄마다 진행 상태를 알려주고 끝나면 전체 줄 수와 같아진다", async () => {
    const { rows } = parseImport(
      [
        HEADER,
        "최신인,C당,22,새아파트,서울 송파구 올림픽로 1,59.9,본인,보유,20,2026-03-27,,",
        "최신인,C당,22,없는아파트,없는 주소,59.9,본인,보유,20,2026-03-27,,",
      ].join("\n"),
    );
    const seen: string[] = [];
    await planImport(rows, [], async () => null, (done, total) => seen.push(`${done}/${total}`));
    expect(seen).toEqual(["0/2", "1/2", "2/2"]);
  });
});
