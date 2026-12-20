import type { MapFilterState } from "@/lib/holdings";

/** 지도 최초 진입 시 기본 필터: 현직(22대) + 보유여부: 보유 */
export const DEFAULT_MAP_FILTER: MapFilterState = {
  scope: "current",
  status: "보유",
  party: undefined,
};

/** 지도 최초 진입 시 중심 좌표: 서울 강남구 청담동 */
export const DEFAULT_MAP_CENTER = {
  lat: 37.5197,
  lng: 127.0535,
  level: 5,
} as const;
