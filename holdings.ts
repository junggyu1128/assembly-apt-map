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
  "본 서비스는 대한민국 국회공보(공직자 재산변동사항 공개), 열린국회정보(open.assembly.go.kr) 및 국토교통부 실거래가 공개시스템의 공공데이터를 기반으로 제작되었습니다. (재산공개 데이터 정제 참고: 투명사회를 위한 정보공개센터·오픈와치, CC BY-SA 4.0)",
  "본 서비스는 공공데이터의 공익적 시각화만을 목적으로 하며, 특정 부동산에 대한 투자 권유·매매 알선 또는 특정 정치인에 대한 비방 목적이 아닙니다.",
  "재산공개 내역의 '신고가액'은 공시가격(공동주택가격) 또는 매입가 기준이므로 실제 매입가와 다를 수 있으며, 화면에 표시되는 '신고가 대비 추정 차액'은 단순 참고용 수치로 실제 실현 손익과 다릅니다.",
  "전세·월세 등 임차권은 제외하고 본인·배우자·직계존비속 소유의 아파트(공동명의·지분 포함) 내역을 표시하며, 전직 의원 내역은 임기 종료(퇴직) 시점의 마지막 재산공개 기준입니다.",
  "사생활 보호 및 개인정보보호법 준수를 위해 동·호수는 수집·공개하지 않으며, 단지 및 전용면적 기준으로 표기합니다.",
  "데이터 오류 제보 및 정정 요청: 매도 완료, 단지 오매칭, 사실과 다른 내역이 발견된 경우 아래 정정 요청 채널로 알려주시면 확인 후 신속히 수정·반영합니다.",
] as const;

/** 데이터 오류 제보 및 정정 요청 이메일 (실제 운영 이메일로 변경해 사용하세요) */
export const CORRECTION_EMAIL = "contact@example.com";

export const DISCLAIMER =
  "공공데이터(국회공보·국토부 실거래가) 시각화 참고용 · 신고가액은 공시가격 기준일 수 있어 실제 매입가·차익과 다릅니다.";
