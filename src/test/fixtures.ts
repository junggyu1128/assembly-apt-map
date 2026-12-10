import type { Dataset } from "@/data/holdings";

export const sampleData: Dataset = {
  apartments: [
    { id: "banpo-xi", name: "반포자이", address: "서울 서초구 신반포로 270", lat: 37.5089, lng: 127.0128 },
    {
      id: "raemian-daechi-palace",
      name: "래미안대치팰리스",
      address: "서울 강남구 삼성로51길 37",
      lat: 37.4945,
      lng: 127.063,
    },
    {
      id: "mapo-raemian-prugio",
      name: "마포래미안푸르지오",
      address: "서울 마포구 마포대로 195",
      lat: 37.554,
      lng: 126.952,
    },
  ],
  members: [
    { id: "kim", name: "김국회", party: "A당", terms: [22] },
    { id: "lee", name: "이의원", party: "B당", terms: [21, 22] },
    { id: "park", name: "박정치", party: "A당", terms: [22] },
  ],
  holdings: [
    { id: "h1", memberId: "kim", apartmentId: "banpo-xi", area: 84.9, ownership: "본인", status: "보유", price: 24, date: "2026-03-27", recentPrice: null, recentDealDate: null },
    { id: "h2", memberId: "lee", apartmentId: "raemian-daechi-palace", area: 94.5, ownership: "부부공동명의(50%)", status: "보유", price: 28, date: "2026-03-27", recentPrice: null, recentDealDate: null },
    { id: "h3", memberId: "park", apartmentId: "mapo-raemian-prugio", area: 84.6, ownership: "배우자", status: "매도", price: 18.5, date: "2025-03-28", recentPrice: null, recentDealDate: null },
  ],
};
