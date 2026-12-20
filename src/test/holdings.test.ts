import { describe, expect, it } from "vitest";
import {
  bubblePrice,
  filterApartments,
  partyList,
  formatPrice,
  holdingsForApartment,
  holdingsForMember,
  searchMembers,
} from "@/lib/holdings";
import { sampleData as d } from "./fixtures";

describe("취득가액 표시", () => {
  it("억 단위로 표시한다", () => {
    expect(formatPrice(24)).toBe("24억");
    expect(formatPrice(18.5)).toBe("18.5억");
  });

  it("말풍선에는 아파트의 최근 취득가액이 나온다", () => {
    expect(bubblePrice(d, "banpo-xi")).toBe("24억");
    expect(bubblePrice(d, "mapo-raemian-prugio")).toBe("18.5억");
  });
});

describe("국회의원별 조회", () => {
  it("이름을 입력하면 해당 의원만 나온다", () => {
    expect(searchMembers(d, "이의원").map((m) => m.name)).toEqual(["이의원"]);
    expect(searchMembers(d, "없는이름")).toEqual([]);
  });

  it("의원의 아파트 이력을 돌려준다", () => {
    const history = holdingsForMember(d, "park");
    expect(history).toHaveLength(1);
    expect(history[0]?.apartment.name).toBe("마포래미안푸르지오");
    expect(history[0]?.status).toBe("매도");
  });

  it("아파트를 보유/매도한 의원을 돌려준다", () => {
    const list = holdingsForApartment(d, "raemian-daechi-palace");
    expect(list.map((h) => h.member.name)).toEqual(["이의원"]);
    expect(list[0]?.ownership).toBe("부부공동명의(50%)");
  });
});

describe("지도 필터", () => {
  const names = (list: { name: string }[]) => list.map((a) => a.name);

  it("전체는 모든 아파트를 보여준다", () => {
    expect(filterApartments(d, { kind: "all" })).toHaveLength(3);
  });

  it("보유중만 보기 / 매도완료만 보기", () => {
    expect(names(filterApartments(d, { kind: "status", status: "보유" }))).toEqual([
      "반포자이",
      "래미안대치팰리스",
    ]);
    expect(names(filterApartments(d, { kind: "status", status: "매도" }))).toEqual(["마포래미안푸르지오"]);
  });

  it("보유했다가 판 아파트는 보유중이 아니라 매도완료에 나온다", () => {
    const sold = {
      ...d,
      holdings: [
        ...d.holdings,
        { ...d.holdings[0]!, id: "h1-sold", status: "매도" as const, date: "2026-09-01" },
      ],
    };
    expect(names(filterApartments(sold, { kind: "status", status: "보유" }))).toEqual(["래미안대치팰리스"]);
    expect(names(filterApartments(sold, { kind: "status", status: "매도" }))).toContain("반포자이");
  });

  it("정당 필터는 등록된 정당 목록에서 고르고, 그 정당 의원의 아파트만 보여준다", () => {
    expect(partyList(d)).toEqual(["A당", "B당"]);
    expect(names(filterApartments(d, { kind: "party", party: "B당" }))).toEqual(["래미안대치팰리스"]);
  });
});
