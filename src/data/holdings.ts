export type HoldingStatus = "보유" | "매도" | "퇴직 시 보유";

export interface Apartment {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  /** 병합된 원본 아파트 ID 목록 (차트 캐시 즉시 조회용) */
  mergedIds?: string[];
}

export interface Member {
  id: string;
  name: string;
  party: string;
  /** 국회 대수 (예: [21, 22]) */
  terms: number[];
  /** 프로필 사진 URL (member.id 기준 1:1 매핑) */
  photoUrl?: string | null;
}

export interface Holding {
  id: string;
  memberId: string;
  apartmentId: string;
  /** 전용면적(㎡) */
  area: number;
  ownership: string;
  status: HoldingStatus;
  /** 취득가액 또는 매도가액 (억원 단위) */
  price: number;
  /** 최초 매수가액 (억원 단위, 매도 차액 계산용) */
  purchasePrice?: number | null;
  /** 기준일 YYYY-MM-DD */
  date: string;
  /** 최근 실거래가 (만원 단위). 최근 거래가 없으면 null */
  recentPrice: number | null;
  /** 최근 실거래 계약일 YYYY-MM-DD */
  recentDealDate: string | null;
}

export interface Dataset {
  apartments: Apartment[];
  members: Member[];
  holdings: Holding[];
}

/** [데이터 기준·유의사항] 안내창에 그대로 보여 주는 문구 */
export const NOTICE_ITEMS = [
  "본 서비스는 대한민국 국회공보(공직자 재산변동사항 공개) 및 국토교통부 실거래가 공개시스템의 공공데이터를 기반으로 제작되었습니다. (재산공개 데이터 정제 참고: 투명사회를 위한 정보공개센터·오픈와치, CC BY-SA 4.0)",
  "전세·월세 등 임차권 및 매도 완료된 자산은 제외하고, 본인·배우자·직계존비속 소유의 아파트(공동명의·지분 포함) 보유 내역만 표시합니다.",
  "전직 의원의 내역은 의원 임기 종료(퇴직) 시점의 마지막 재산공개 기준이며, 퇴직 이후의 매매 여부는 반영되지 않습니다.",
  "사생활 보호 및 개인정보보호법 준수를 위해 동·호수는 수집하거나 공개하지 않으며, 단지 및 전용면적 기준으로 표기합니다.",
  "재산공개 내역의 신고가액은 공시가격 또는 매입가 기준이므로 현재 실거래가와 차이가 있을 수 있습니다.",
] as const;

export const DISCLAIMER =
  "본 데이터는 대한민국 국회공보 재산공개 자료 및 국토교통부 실거래가 공개시스템 기준입니다.";
