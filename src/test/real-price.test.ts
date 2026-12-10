import { describe, expect, it } from "vitest";
import { bubblePrice, formatManwon, recentTradesForApartment } from "@/lib/holdings";
import { LAWD_CODES } from "@/lib/lawd-codes.server";
import { lawdCode, parseTrades, pickRecentTrade, recentMonths, TradeApiError, type Trade } from "@/lib/real-price";
import { sampleData } from "./fixtures";

describe("주소 -> 시·군·구 코드", () => {
  it("도로명주소의 시·군·구를 5자리 코드로 바꾼다", () => {
    expect(lawdCode("서울 서초구 신반포로 270", LAWD_CODES)).toBe("11650");
    expect(lawdCode("서울특별시 강남구 삼성로51길 37", LAWD_CODES)).toBe("11680");
    expect(lawdCode("서울 마포구 마포대로 195", LAWD_CODES)).toBe("11440");
  });
  it("시 아래 구가 있으면 구 코드를 쓴다", () => {
    expect(lawdCode("경기 성남시 분당구 판교역로 1", LAWD_CODES)).toBe("41135");
    expect(lawdCode("경기도 과천시 별양로 1", LAWD_CODES)).toBe("41290");
    expect(lawdCode("세종 한누리대로 1", LAWD_CODES)).toBe("36110");
  });
  it("모르는 주소는 null", () => {
    expect(lawdCode("어딘가 모르는구 1", LAWD_CODES)).toBeNull();
    expect(lawdCode("", LAWD_CODES)).toBeNull();
  });
});

describe("조회 기간", () => {
  it("이번 달을 포함한 최근 3개월을 한국 시간 기준으로 돌려준다", () => {
    expect(recentMonths(new Date("2026-12-10T10:30:00Z"))).toEqual(["202612", "202611", "202610"]);
    expect(recentMonths(new Date("2026-01-31T16:00:00Z"))).toEqual(["202602", "202601", "202512"]);
  });
});

const xml = `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>
<item><aptNm>반포자이</aptNm><cdealDay> </cdealDay><cdealType> </cdealType><dealAmount>395,000</dealAmount><dealDay>3</dealDay><dealMonth>11</dealMonth><dealYear>2026</dealYear><excluUseAr>84.943</excluUseAr></item>
<item><aptNm>반포자이</aptNm><cdealDay>26.11.20</cdealDay><cdealType>O</cdealType><dealAmount>500,000</dealAmount><dealDay>15</dealDay><dealMonth>11</dealMonth><dealYear>2026</dealYear><excluUseAr>84.943</excluUseAr></item>
</items><numOfRows>1000</numOfRows><pageNo>1</pageNo><totalCount>2</totalCount></body></response>`;

describe("국토교통부 응답 읽기", () => {
  it("거래금액은 만원 단위 숫자, 날짜는 YYYY-MM-DD로 읽고 해제된 거래는 뺀다", () => {
    const { trades, totalCount } = parseTrades(xml);
    expect(totalCount).toBe(2);
    expect(trades).toEqual([{ name: "반포자이", area: 84.943, price: 395000, date: "2026-11-03" }]);
  });
  it("인증키 오류 응답은 이유와 함께 실패한다", () => {
    const err = `<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</errMsg><returnAuthMsg>등록되지 않은 서비스키</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`;
    expect(() => parseTrades(err)).toThrow(TradeApiError);
    expect(() => parseTrades(err)).toThrow("등록되지 않은 서비스키");
  });
});

describe("가장 비슷한 최신 거래 고르기", () => {
  const trades: Trade[] = [
    { name: "반포자이", area: 59.98, price: 300000, date: "2026-12-01" },
    { name: "반포자이", area: 84.94, price: 390000, date: "2026-10-05" },
    { name: "반포자이", area: 84.99, price: 400000, date: "2026-11-20" },
    { name: "반포리체", area: 84.9, price: 350000, date: "2026-12-05" },
    { name: "마포래미안푸르지오2단지", area: 84.59, price: 240000, date: "2026-11-11" },
  ];
  it("같은 단지에서 전용면적이 가장 가까운 거래 중 최신 거래를 고른다", () => {
    expect(pickRecentTrade(trades, "반포자이", 84.9)).toEqual(trades[2]);
    expect(pickRecentTrade(trades, "반포자이", 59)).toEqual(trades[0]);
  });
  it("단지 번호가 붙은 이름도 같은 아파트로 본다", () => {
    expect(pickRecentTrade(trades, "마포래미안푸르지오", 84.6)?.price).toBe(240000);
  });
  it("비슷한 이름의 단지가 없으면 null", () => {
    expect(pickRecentTrade(trades, "래미안대치팰리스", 94.5)).toBeNull();
  });
});

describe("화면에 보이는 가격", () => {
  it("만원 단위를 억으로 표시한다", () => {
    expect(formatManwon(395000)).toBe("39.5억");
    expect(formatManwon(240000)).toBe("24억");
  });
  it("말풍선은 최근 실거래가를 먼저, 없으면 신고가액을 보여준다", () => {
    const data = {
      ...sampleData,
      holdings: sampleData.holdings.map((h) =>
        h.id === "h1" ? { ...h, recentPrice: 395000, recentDealDate: "2026-11-03" } : h,
      ),
    };
    expect(bubblePrice(data, "banpo-xi")).toBe("39.5억");
    expect(bubblePrice(data, "raemian-daechi-palace")).toBe("28억");
    expect(recentTradesForApartment(data, "banpo-xi")).toEqual([{ area: 84.9, price: 395000, date: "2026-11-03" }]);
    expect(recentTradesForApartment(data, "raemian-daechi-palace")).toEqual([]);
  });
});
