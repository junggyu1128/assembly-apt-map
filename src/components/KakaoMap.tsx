import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Apartment, Dataset } from "@/data/holdings";
import { bubblePrice, formatBubbleApartmentName } from "@/lib/holdings";
import { chartCacheQuery } from "@/lib/holdings-data";

// 카카오 JavaScript 키는 공개용(publishable) 키라 코드에 둡니다.
const KAKAO_JS_KEY = "cc3a79ad2588a0170606561b35bdd664";
const SDK_URL = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${KAKAO_JS_KEY}&autoload=false&libraries=services`;

const CHEONGDAM_LAT = 37.5197;
const CHEONGDAM_LNG = 127.0535;
const CHEONGDAM_LEVEL = 5;

type KakaoLatLng = object;
interface KakaoLatLngObj {
  getLat(): number;
  getLng(): number;
}
interface KakaoBounds {
  extend(latlng: KakaoLatLng): void;
  getSouthWest?(): KakaoLatLngObj;
  getNorthEast?(): KakaoLatLngObj;
}
interface KakaoMapInstance {
  setBounds(bounds: KakaoBounds, pt?: number, pr?: number, pb?: number, pl?: number): void;
  panTo(latlng: KakaoLatLng): void;
  setCenter(latlng: KakaoLatLng): void;
  getCenter(): KakaoLatLngObj;
  getBounds?(): KakaoBounds;
  getLevel(): number;
  setLevel(level: number, options?: { animate?: boolean; anchor?: KakaoLatLng }): void;
  setMaxLevel?(level: number): void;
  relayout(): void;
}
interface KakaoOverlay {
  setMap(map: KakaoMapInstance | null): void;
  setZIndex(z: number): void;
}
interface KakaoPlaceResult {
  x: string;
  y: string;
  place_name: string;
  address_name: string;
  road_address_name: string;
  category_group_code: string;
}
interface KakaoNamespace {
  maps: {
    load(callback: () => void): void;
    LatLng: new (lat: number, lng: number) => KakaoLatLng;
    LatLngBounds: new () => KakaoBounds;
    Map: new (el: HTMLElement, options: { center: KakaoLatLng; level: number }) => KakaoMapInstance;
    CustomOverlay: new (options: {
      position: KakaoLatLng;
      content: HTMLElement;
      yAnchor: number;
      clickable: boolean;
    }) => KakaoOverlay;
    event: {
      addListener(target: KakaoMapInstance, type: string, handler: () => void): void;
    };
    services: {
      Geocoder: new () => {
        addressSearch(
          address: string,
          callback: (result: { x: string; y: string }[], status: string) => void,
        ): void;
      };
      Places: new () => {
        keywordSearch(
          keyword: string,
          callback: (result: KakaoPlaceResult[], status: string) => void,
          options?: { size?: number },
        ): void;
      };
      Status: { OK: string; ZERO_RESULT: string; ERROR: string };
    };
  };
}

declare global {
  interface Window {
    kakao?: KakaoNamespace;
  }
}

let sdkPromise: Promise<KakaoNamespace> | undefined;
let preconnected = false;

function ensurePreconnect(): void {
  if (preconnected || typeof document === "undefined") return;
  preconnected = true;
  const hosts = ["https://dapi.kakao.com", "https://t1.daumcdn.net", "https://mts.daumcdn.net"];
  for (const href of hosts) {
    if (document.querySelector(`link[rel="preconnect"][href="${href}"]`)) continue;
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = href;
    link.crossOrigin = "anonymous";
    document.head.appendChild(link);
  }
}

function isValidKoreaCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 33.0 &&
    lat <= 38.65 &&
    lng >= 124.5 &&
    lng <= 131.0
  );
}

function moveMapTo(
  map: KakaoMapInstance,
  kakao: KakaoNamespace,
  lat: number,
  lng: number,
  level?: number,
): void {
  if (!isValidKoreaCoord(lat, lng)) return;
  const pos = new kakao.maps.LatLng(lat, lng);
  // Kakao Maps에서 setLevel 직후 panTo를 호출하면 애니메이션이 겹쳐 엉뚱한 좌표로 쏠리는 문제가 있음
  if (typeof level === "number") {
    map.setLevel(level, { animate: false });
  }
  map.setCenter(pos);
}

function isGenericApartmentName(name: string, address?: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  const bubble = formatBubbleApartmentName(trimmed, address).trim();
  for (const candidate of [trimmed, bubble]) {
    if (!candidate) return true;
    // 1) 미기재, 동/읍/면/리 + 아파트 (예: 부림동 아파트, 별양동 아파트, 한남동)
    if (/^(?:미기재|[가-힣0-9]+(?:동[0-9]*가?|읍|면|리))\s*(?:아파트)?$/u.test(candidate)) return true;
    // 2) 순수 지번/번지 형태 (예: 241-21, 241-12, 산12-3, 86, 241-21번지)
    if (/^(?:산?\s*\d+(?:-\d+)?(?:번지)?)$/u.test(candidate)) return true;
    // 3) 시/구/동 + 지번만 있는 형태 (예: 용산구 서빙고동 241-21, 서빙고동 241-21)
    if (/^(?:[가-힣0-9]+(?:시|군|구|동[0-9]*가?|읍|면|리)\s+)+산?\d+(?:-\d+)?(?:번지)?(?:\s*아파트)?$/u.test(candidate)) return true;
    // 4) 주민센터·관공서 등 명백히 아파트가 아닌 명칭
    if (/(?:주민센터|행정복지센터|동사무소|면사무소|읍사무소|구청|시청|군청)$/u.test(candidate)) return true;
  }
  return false;
}

function isNonApartmentPlace(placeName: string): boolean {
  return /(?:주민센터|행정복지센터|동사무소|면사무소|읍사무소|구청|시청|군청|파출소|지구대|우체국|보건소|초등학교|중학교|고등학교|어린이집|유치원|교회|성당|사찰|은행|병원|의원|약국|주유소|주차장)$/u.test(
    placeName.trim(),
  );
}

function simplifiedComplexName(name: string): string {
  return name
    .replace(/\([^)]*\)/g, " ")
    .replace(/아파트$/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractRegionTokens(address: string): { gu: string | null; dong: string | null } {
  const tokens = address.trim().split(/\s+/);
  const gu = tokens.find((t) => /[구군]$/u.test(t)) ?? null;
  const dong = tokens.find((t) => /(?:동[0-9]*가?|읍|면|리)$/u.test(t)) ?? null;
  return { gu, dong };
}

function searchKeywordPlace(
  kakao: KakaoNamespace,
  keyword: string,
  address: string,
): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    const { gu, dong } = extractRegionTokens(address);
    new kakao.maps.services.Places().keywordSearch(
      keyword,
      (result, status) => {
        if (status !== kakao.maps.services.Status.OK || result.length === 0) {
          return resolve(null);
        }
        const inRegion = result.filter((item) => {
          const fullAddr = `${item.address_name} ${item.road_address_name}`;
          if (gu) return fullAddr.includes(gu);
          if (dong) return fullAddr.includes(dong);
          return true;
        });
        const pool = inRegion.length > 0 ? inRegion : result;
        const best =
          pool.find((item) => item.category_group_code === "AT4" && (!dong || item.address_name.includes(dong))) ??
          pool.find((item) => item.category_group_code === "AT4") ??
          pool.find((item) => dong && item.address_name.includes(dong)) ??
          pool[0];

        const lat = Number(best?.y);
        const lng = Number(best?.x);
        if (!best || !isFinite(lat) || !isFinite(lng)) return resolve(null);
        resolve({ lat, lng });
      },
      { size: 10 },
    );
  });
}

function searchRawAddress(
  kakao: KakaoNamespace,
  address: string,
): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    new kakao.maps.services.Geocoder().addressSearch(address, (result, status) => {
      const first = result[0];
      const lat = Number(first?.y);
      const lng = Number(first?.x);
      if (status !== kakao.maps.services.Status.OK || !first || !isFinite(lat) || !isFinite(lng)) {
        return resolve(null);
      }
      resolve({ lat, lng });
    });
  });
}

export { isGenericApartmentName };

export async function resolveApartmentFromAddress(
  address: string,
  apartmentName?: string,
): Promise<{ name: string | null; lat: number; lng: number } | null> {
  const kakao = await loadKakao();
  const cleanAddr = address.trim();
  const cleanName = (apartmentName ?? "").trim();

  if (cleanName && !isGenericApartmentName(cleanName)) {
    const coords = await geocodeAddress(cleanAddr, cleanName);
    return coords ? { name: null, ...coords } : null;
  }

  const { gu, dong } = extractRegionTokens(cleanAddr);
  const queryBase =
    cleanName && /\d+/.test(cleanName) && !cleanAddr.includes(cleanName)
      ? `${cleanAddr} ${cleanName}`
      : cleanAddr;

  const found = await new Promise<{ name: string; lat: number; lng: number } | null>((resolve) => {
    new kakao.maps.services.Places().keywordSearch(
      `${queryBase} 아파트`,
      (result, status) => {
        if (status !== kakao.maps.services.Status.OK || result.length === 0) return resolve(null);
        const valid = result.filter((item) => !isNonApartmentPlace(item.place_name));
        const inRegion = valid.filter((item) => {
          const full = `${item.address_name} ${item.road_address_name}`;
          if (gu && !full.includes(gu)) return false;
          if (dong && !full.includes(dong)) return false;
          return true;
        });
        const pool = inRegion.length > 0 ? inRegion : valid;
        const best =
          pool.find((item) => item.category_group_code === "AT4") ??
          pool.find((item) => /아파트|자이|래미안|푸르지오|힐스테이트|아이파크|더샵|롯데캐슬|e편한세상|편한세상|위브|센트레빌|파크|타운|빌리지|맨션|하이츠/u.test(item.place_name)) ??
          pool[0];
        if (!best) return resolve(null);
        const lat = Number(best.y);
        const lng = Number(best.x);
        if (!isFinite(lat) || !isFinite(lng)) return resolve(null);
        resolve({ name: best.place_name.trim(), lat, lng });
      },
      { size: 10 },
    );
  });
  if (found) return found;

  const fallback = await searchRawAddress(kakao, queryBase);
  return fallback ? { name: null, ...fallback } : null;
}

export async function geocodeAddress(
  address: string,
  apartmentName?: string,
): Promise<{ lat: number; lng: number } | null> {
  const kakao = await loadKakao();
  const cleanAddr = address.trim();
  const cleanName = (apartmentName ?? "").trim();

  if (cleanName && !isGenericApartmentName(cleanName)) {
    const byFullKeyword = await searchKeywordPlace(kakao, `${cleanAddr} ${cleanName}`, cleanAddr);
    if (byFullKeyword) return byFullKeyword;

    const shortName = simplifiedComplexName(cleanName);
    if (shortName && shortName !== cleanName) {
      const byShortKeyword = await searchKeywordPlace(kakao, `${cleanAddr} ${shortName}`, cleanAddr);
      if (byShortKeyword) return byShortKeyword;
    }
  }

  return searchRawAddress(kakao, cleanAddr);
}

/** Supabase 데이터 요청과 병렬로 카카오맵 SDK를 미리 받아 초기 로딩 시간을 단축합니다. */
export function preloadKakao(): void {
  if (typeof window === "undefined") return;
  ensurePreconnect();
  void loadKakao().catch(() => {
    // 실제 지도 컴포넌트의 error UI에서 재시도 처리
  });
}

function loadKakao(): Promise<KakaoNamespace> {
  if (sdkPromise) return sdkPromise;
  ensurePreconnect();
  sdkPromise = new Promise<KakaoNamespace>((resolve, reject) => {
    const ready = () => {
      const kakao = window.kakao;
      if (!kakao) return reject(new Error("Kakao SDK unavailable"));
      kakao.maps.load(() => resolve(kakao));
    };
    if (window.kakao) return ready();
    const existing = document.querySelector(`script[src="${SDK_URL}"]`) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", ready, { once: true });
      existing.addEventListener("error", () => reject(new Error("Kakao SDK failed to load")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = ready;
    script.onerror = () => reject(new Error("Kakao SDK failed to load"));
    document.head.appendChild(script);
  });
  sdkPromise.catch(() => {
    sdkPromise = undefined;
  });
  return sdkPromise;
}

/** 동일한 좌표에 여러 단지가 몰릴 때 말풍선이 완전히 가려지지 않도록 미세 분산합니다. */
function spreadOverlappingCoords(apartments: Apartment[]): Map<string, { lat: number; lng: number }> {
  const groups = new Map<string, Apartment[]>();
  for (const apt of apartments) {
    const key = `${apt.lat.toFixed(5)},${apt.lng.toFixed(5)}`;
    const list = groups.get(key) ?? [];
    list.push(apt);
    groups.set(key, list);
  }
  const positions = new Map<string, { lat: number; lng: number }>();
  for (const list of groups.values()) {
    if (list.length === 1) {
      const only = list[0]!;
      positions.set(only.id, { lat: only.lat, lng: only.lng });
      continue;
    }
    const radius = 0.00038;
    list.forEach((apt, idx) => {
      const angle = (2 * Math.PI * idx) / list.length;
      positions.set(apt.id, {
        lat: apt.lat + radius * Math.sin(angle),
        lng: apt.lng + radius * Math.cos(angle) * 1.25,
      });
    });
  }
  return positions;
}

interface BubbleEntry {
  el: HTMLElement;
  priceEl: HTMLElement;
  overlay: KakaoOverlay;
  lat: number;
  lng: number;
  attached: boolean;
}

interface KakaoMapProps {
  /** 초기 로딩 중에도 지도를 먼저 띄울 수 있도록 undefined 허용 */
  data: Dataset | undefined;
  /** 필터에 맞아 지도에 보여 줄 아파트 */
  shown: Apartment[];
  selectedId: string | null;
  visible: boolean;
  onSelect: (id: string | null) => void;
  /** 검색창에서 지역·지하철역·학교·아파트 선택 시 지도 이동용 좌표 */
  focusLocation?: { lat: number; lng: number; level?: number; seq: number } | null;
}

function applyBubbleVisual(el: HTMLElement, overlay: KakaoOverlay, selected: boolean): void {
  const isMuted = el.dataset["sold"] === "true";
  el.dataset["selected"] = String(selected);
  overlay.setZIndex(selected ? 10 : 1);
  // v37(0.67 / 0.75) 대비 1.5배 확대: 0.67 * 1.5 ≈ 1.00, 0.75 * 1.5 ≈ 1.12
  el.style.transform = selected ? "scale(1.12)" : "scale(1)";
  el.style.backgroundColor = isMuted ? "#64748b" : "#2563eb";
  el.style.border = selected
    ? "2px solid #0f172a"
    : isMuted
      ? "1px solid #475569"
      : "1px solid #1d4ed8";
}

export function KakaoMap({ data, shown, selectedId, visible, onSelect, focusLocation }: KakaoMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<KakaoMapInstance | null>(null);
  const kakaoRef = useRef<KakaoNamespace | null>(null);
  const { data: chartCacheMap } = useQuery({ ...chartCacheQuery, enabled: false });
  const chartCacheRef = useRef(chartCacheMap);
  chartCacheRef.current = chartCacheMap;

  const bubblesRef = useRef(new Map<string, BubbleEntry>());
  const clusterOverlaysRef = useRef<KakaoOverlay[]>([]);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const focusLocationRef = useRef(focusLocation);
  focusLocationRef.current = focusLocation;
  const userInteractedRef = useRef(false);
  const prevSelectedRef = useRef<string | null>(null);
  const lastFocusSeqRef = useRef<number>(-1);

  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [origin, setOrigin] = useState("");

  // O(N + M) 인덱싱: 데이터 변경 시 지도 인스턴스를 파괴하지 않고 색인만 재계산
  const processedData = useMemo(() => {
    if (!data) return null;
    const koreaApts = data.apartments.filter(
      (a) => isValidKoreaCoord(a.lat, a.lng) && !isGenericApartmentName(a.name, a.address),
    );
    const displayCoords = spreadOverlappingCoords(koreaApts);
    const aptById = new Map<string, Apartment>();
    for (const apt of data.apartments) aptById.set(apt.id, apt);

    const isMutedByApt = new Map<string, boolean>();
    const holdingsState = new Map<string, { total: number; muted: number }>();
    for (const h of data.holdings) {
      const cur = holdingsState.get(h.apartmentId) ?? { total: 0, muted: 0 };
      cur.total += 1;
      if (h.status === "매도" || h.status === "퇴직 시 보유") cur.muted += 1;
      holdingsState.set(h.apartmentId, cur);
    }
    for (const [aptId, st] of holdingsState) {
      isMutedByApt.set(aptId, st.total > 0 && st.total === st.muted);
    }

    return { koreaApts, displayCoords, aptById, isMutedByApt };
  }, [data]);

  const dataRef = useRef(data);
  dataRef.current = data;
  const processedRef = useRef(processedData);
  processedRef.current = processedData;
  const shownIds = useMemo(() => new Set(shown.map((a) => a.id)), [shown]);
  const shownIdsRef = useRef(shownIds);
  shownIdsRef.current = shownIds;

  // 현재 화면(viewport + 여유 25%) 안의 필터 통과 단지들만 말풍선을 지연 생성/부착
  // 지도 축소 시(level >= 7): 지역별(시/도 또는 구/시) 단지 개수 클러스터 말풍선만 표시
  // 지도 확대 시(level <= 6): 개별 아파트 말풍선 표시
  const syncVisibleOverlays = useCallback(() => {
    const map = mapRef.current;
    const kakao = kakaoRef.current;
    const pd = processedRef.current;
    const curData = dataRef.current;
    if (!map || !kakao || !pd || !curData) return;

    const level = map.getLevel();
    const bubbles = bubblesRef.current;
    const prevClusters = clusterOverlaysRef.current;
    for (const ov of prevClusters) ov.setMap(null);
    clusterOverlaysRef.current = [];

    if (level >= 7) {
      // 축소 상태: 개별 말풍선 모두 숨김
      for (const entry of bubbles.values()) {
        if (entry.attached) {
          entry.overlay.setMap(null);
          entry.attached = false;
        }
      }

      const activeIds = shownIdsRef.current;
      const groups = new Map<string, { label: string; count: number; latSum: number; lngSum: number }>();

      for (const apt of pd.koreaApts) {
        if (!activeIds.has(apt.id)) continue;
        const tokens = apt.address.trim().split(/\s+/);
        // 광역 축소(level >= 9): 시/도 기준, 중간 축소(level 7~8): 시/구 기준
        const regionLabel =
          level >= 9
            ? (tokens[0] ?? "기타")
                .replace(/특별시|광역시|특별자치시|특별자치도/gu, "")
                .replace(/경기도/gu, "경기")
                .replace(/강원도/gu, "강원")
                .replace(/충청북도/gu, "충북")
                .replace(/충청남도/gu, "충남")
                .replace(/전라북도/gu, "전북")
                .replace(/전라남도/gu, "전남")
                .replace(/경상북도/gu, "경북")
                .replace(/경상남도/gu, "경남")
            : tokens.length >= 2
              ? tokens[1]!
              : (tokens[0] ?? "기타");

        const g = groups.get(regionLabel) ?? { label: regionLabel, count: 0, latSum: 0, lngSum: 0 };
        g.count += 1;
        g.latSum += apt.lat;
        g.lngSum += apt.lng;
        groups.set(regionLabel, g);
      }

      const nextClusters: KakaoOverlay[] = [];
      for (const g of groups.values()) {
        const avgLat = g.latSum / g.count;
        const avgLng = g.lngSum / g.count;
        const el = createClusterBubble(g.label, g.count, () => {
          const nextLevel = level >= 9 ? 7 : 5;
          moveMapTo(map, kakao, avgLat, avgLng, nextLevel);
          syncRef.current();
        });
        const overlay = new kakao.maps.CustomOverlay({
          position: new kakao.maps.LatLng(avgLat, avgLng),
          content: el,
          yAnchor: 0.5,
          clickable: true,
        });
        overlay.setMap(map);
        nextClusters.push(overlay);
      }
      clusterOverlaysRef.current = nextClusters;
      return;
    }

    const bounds = map.getBounds?.();
    const sw = bounds?.getSouthWest?.();
    const ne = bounds?.getNorthEast?.();

    let minLat: number;
    let maxLat: number;
    let minLng: number;
    let maxLng: number;
    if (sw && ne) {
      const swLat = sw.getLat();
      const swLng = sw.getLng();
      const neLat = ne.getLat();
      const neLng = ne.getLng();
      const padLat = Math.max((neLat - swLat) * 0.25, 0.005);
      const padLng = Math.max((neLng - swLng) * 0.25, 0.005);
      minLat = swLat - padLat;
      maxLat = neLat + padLat;
      minLng = swLng - padLng;
      maxLng = neLng + padLng;
    } else {
      const c = map.getCenter();
      minLat = c.getLat() - 0.06;
      maxLat = c.getLat() + 0.06;
      minLng = c.getLng() - 0.06;
      maxLng = c.getLng() + 0.06;
    }

    const activeIds = shownIdsRef.current;
    const selId = selectedIdRef.current;

    for (const apt of pd.koreaApts) {
      const coords = pd.displayCoords.get(apt.id) ?? { lat: apt.lat, lng: apt.lng };
      const inBounds =
        coords.lat >= minLat && coords.lat <= maxLat && coords.lng >= minLng && coords.lng <= maxLng;
      const shouldShow = activeIds.has(apt.id) && (inBounds || apt.id === selId);

      const existing = bubbles.get(apt.id);
      if (shouldShow) {
        if (!existing) {
          const isMuted = pd.isMutedByApt.get(apt.id) ?? false;
          const { el, priceEl } = createBubble(
            apt,
            bubblePrice(curData, apt.id, chartCacheRef.current),
            isMuted,
            () => onSelectRef.current(apt.id),
          );
          const overlay = new kakao.maps.CustomOverlay({
            position: new kakao.maps.LatLng(coords.lat, coords.lng),
            content: el,
            yAnchor: 1.18,
            clickable: true,
          });
          applyBubbleVisual(el, overlay, apt.id === selId);
          overlay.setMap(map);
          bubbles.set(apt.id, { el, priceEl, overlay, lat: coords.lat, lng: coords.lng, attached: true });
        } else if (!existing.attached) {
          existing.overlay.setMap(map);
          existing.attached = true;
        }
      } else if (existing && existing.attached) {
        existing.overlay.setMap(null);
        existing.attached = false;
      }
    }
  }, []);

  const syncRef = useRef(syncVisibleOverlays);
  syncRef.current = syncVisibleOverlays;

  // 1) 카카오맵 기본 인스턴스를 데이터 도착 전에 즉시 띄워 초기 화면 속도 극대화
  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    userInteractedRef.current = false;
    const bubbles = bubblesRef.current;

    loadKakao()
      .then((kakao) => {
        const container = containerRef.current;
        if (cancelled || !container) return;
        const cheongdamCenter = new kakao.maps.LatLng(CHEONGDAM_LAT, CHEONGDAM_LNG);
        const map = new kakao.maps.Map(container, {
          center: cheongdamCenter,
          level: CHEONGDAM_LEVEL,
        });
        map.setMaxLevel?.(12);

        const clampToKorea = () => {
          const level = map.getLevel();
          if (level > 12) map.setLevel(12, { animate: false });
          const c = map.getCenter();
          const lat = c.getLat();
          const lng = c.getLng();
          const clampedLat = Math.min(38.55, Math.max(33.1, lat));
          const clampedLng = Math.min(130.9, Math.max(125.0, lng));
          if (Math.abs(lat - clampedLat) > 0.001 || Math.abs(lng - clampedLng) > 0.001) {
            map.setCenter(new kakao.maps.LatLng(clampedLat, clampedLng));
          }
        };

        kakao.maps.event.addListener(map, "dragstart", () => {
          userInteractedRef.current = true;
        });
        kakao.maps.event.addListener(map, "dragend", () => {
          userInteractedRef.current = true;
          clampToKorea();
        });
        kakao.maps.event.addListener(map, "zoom_changed", () => {
          clampToKorea();
        });
        kakao.maps.event.addListener(map, "idle", () => {
          syncRef.current();
        });
        kakao.maps.event.addListener(map, "click", () => onSelectRef.current(null));

        kakaoRef.current = kakao;
        mapRef.current = map;

        const recenterCheongdam = () => {
          if (cancelled || mapRef.current !== map) return;
          map.relayout();
          if (
            !selectedIdRef.current &&
            !focusLocationRef.current &&
            !userInteractedRef.current
          ) {
            map.setLevel(CHEONGDAM_LEVEL, { animate: false });
            map.setCenter(cheongdamCenter);
          }
          syncRef.current();
        };
        requestAnimationFrame(recenterCheongdam);
        setTimeout(recenterCheongdam, 180);
        setStatus("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setOrigin(window.location.origin);
        setStatus("error");
      });

    return () => {
      cancelled = true;
      for (const { overlay } of bubbles.values()) overlay.setMap(null);
      bubbles.clear();
      for (const ov of clusterOverlaysRef.current) ov.setMap(null);
      clusterOverlaysRef.current = [];
      mapRef.current = null;
    };
  }, [attempt]);

  // 2) 데이터 갱신 시 캐시된 말풍선만 정리 후 재부착 (지도 자체는 다시 만들지 않음)
  useEffect(() => {
    const bubbles = bubblesRef.current;
    for (const { overlay } of bubbles.values()) overlay.setMap(null);
    bubbles.clear();
    if (status === "ready" && processedData) {
      syncRef.current();
    }
  }, [processedData, status]);

  // 3) 20년 실거래가 차트 캐시가 뒤늦게 로드되면 이미 생성된 말풍선 가격만 가볍게 갱신
  useEffect(() => {
    if (!chartCacheMap || !data || !processedData) return;
    for (const [id, entry] of bubblesRef.current) {
      const nextText = bubblePrice(data, id, chartCacheMap);
      if (entry.priceEl.textContent !== nextText) {
        entry.priceEl.textContent = nextText;
        const apt = processedData.aptById.get(id);
        if (apt) entry.el.setAttribute("aria-label", `${apt.name} ${nextText} 상세 보기`);
      }
    }
  }, [chartCacheMap, data, processedData, status]);

  // 4) 필터 변경 시 현재 화면 영역 내 말풍선만 즉시 갱신
  useEffect(() => {
    if (status !== "ready") return;
    syncRef.current();
  }, [shownIds, status]);

  // 5) 검색창에서 지역·지하철역·학교·아파트 선택 시 해당 좌표로 정확히 이동 (setLevel 비애니메이션 후 setCenter)
  useEffect(() => {
    if (!focusLocation || status !== "ready") return;
    if (lastFocusSeqRef.current === focusLocation.seq) return;
    const map = mapRef.current;
    const kakao = kakaoRef.current;
    if (!map || !kakao) return;

    lastFocusSeqRef.current = focusLocation.seq;
    userInteractedRef.current = true;
    prevSelectedRef.current = selectedIdRef.current;
    moveMapTo(map, kakao, focusLocation.lat, focusLocation.lng, focusLocation.level);
    syncRef.current();
  }, [focusLocation, status]);

  // 6) 선택된 말풍선 강조 + 지도 이동 (맵 준비 전에는 prevSelectedRef 를 선반영하지 않음)
  useEffect(() => {
    for (const [id, entry] of bubblesRef.current) {
      applyBubbleVisual(entry.el, entry.overlay, id === selectedId);
    }
    if (status !== "ready" || !mapRef.current || !kakaoRef.current) return;

    if (!selectedId) {
      prevSelectedRef.current = null;
      return;
    }

    if (selectedId !== prevSelectedRef.current) {
      const coords =
        processedData?.displayCoords.get(selectedId) ??
        (() => {
          const apt = processedData?.aptById.get(selectedId);
          return apt && isValidKoreaCoord(apt.lat, apt.lng) ? { lat: apt.lat, lng: apt.lng } : null;
        })();

      if (coords) {
        userInteractedRef.current = true;
        moveMapTo(mapRef.current, kakaoRef.current, coords.lat, coords.lng);
        syncRef.current();
        const entry = bubblesRef.current.get(selectedId);
        if (entry) applyBubbleVisual(entry.el, entry.overlay, true);
      }
      prevSelectedRef.current = selectedId;
    }
  }, [selectedId, status, processedData]);

  // 7) 탭 전환으로 다시 보일 때 지도 크기 재계산 및 말풍선 동기화
  useEffect(() => {
    if (!visible) return;
    const raf = requestAnimationFrame(() => {
      mapRef.current?.relayout();
      syncRef.current();
    });
    return () => cancelAnimationFrame(raf);
  }, [visible]);

  return (
    <div className="relative h-full w-full bg-neutral-100">
      <div
        ref={containerRef}
        className="h-full w-full"
        style={{ filter: "brightness(1.06) contrast(1.03) saturate(0.95)" }}
        aria-label="국회의원 보유 아파트 지도"
      />

      {status === "loading" && (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
          지도를 불러오는 중…
        </div>
      )}

      {status === "error" && (
        <div className="absolute inset-0 overflow-y-auto bg-muted px-4 py-6">
          <div className="rounded-xl border bg-card p-4 shadow-sm">
            <p className="text-sm font-semibold text-foreground">지도를 불러오지 못했습니다</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              카카오 개발자 콘솔의 앱 &gt; 플랫폼 키 &gt; JavaScript 키 &gt; JavaScript SDK 도메인에 아래
              주소를 그대로 등록한 뒤 다시 시도해 주세요.
            </p>
            <p
              data-testid="kakao-origin"
              className="mt-2 select-all break-all rounded-md bg-muted px-2 py-1.5 font-mono text-xs text-foreground"
            >
              {origin}
            </p>
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="mt-3 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-strong"
            >
              다시 시도
            </button>
            <p className="mt-3 text-xs text-muted-foreground">
              그동안은 아래 목록에서 아파트를 선택할 수 있습니다.
            </p>
          </div>
          <ul className="mt-3 space-y-2">
            {shown.map((apt) => (
              <li key={apt.id}>
                <button
                  type="button"
                  onClick={() => onSelect(apt.id)}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border bg-card p-3 text-left shadow-sm transition-colors hover:bg-accent"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-foreground">
                      {apt.name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {apt.address}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-md bg-primary px-2 py-1 text-sm font-bold text-primary-foreground">
                    {data ? bubblePrice(data, apt.id, chartCacheMap) : "-"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function createBubble(
  apt: Apartment,
  priceText: string,
  isMuted: boolean,
  onClick: () => void,
): { el: HTMLElement; priceEl: HTMLElement } {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "price-bubble";
  if (isMuted) el.dataset["sold"] = "true";
  el.setAttribute("aria-label", `${apt.name} ${priceText} 상세 보기`);

  // v37 대비 1.5배 확대: 0.67 * 1.5 ≈ 1.00 (선명한 1:1 픽셀 렌더링)
  // 보유중: 파란색 계열 / 매도완료(퇴직 시 보유 포함): 회색 계열
  Object.assign(el.style, {
    display: "inline-flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: "4px 8px",
    gap: "2px",
    borderRadius: "9px",
    lineHeight: "1.15",
    backgroundColor: isMuted ? "#64748b" : "#2563eb",
    border: isMuted ? "1px solid #475569" : "1px solid #1d4ed8",
    boxShadow: "0 2px 6px rgba(15, 23, 42, 0.22)",
    color: "#ffffff",
    opacity: "1",
    visibility: "visible",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transform: "scale(1)",
    transformOrigin: "50% 100%",
  });

  const name = document.createElement("span");
  name.className = "price-bubble-name";
  name.textContent = formatBubbleApartmentName(apt.name, apt.address) || apt.name;
  Object.assign(name.style, {
    display: "block",
    fontSize: "12px",
    fontWeight: "600",
    color: isMuted ? "#e2e8f0" : "#dbeafe",
    maxWidth: "112px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  });

  const price = document.createElement("span");
  price.className = "price-bubble-price";
  price.textContent = priceText || "실거래 없음";
  Object.assign(price.style, {
    display: "block",
    fontSize: "13px",
    fontWeight: "800",
    color: "#ffffff",
    whiteSpace: "nowrap",
  });

  el.append(name, price);
  el.addEventListener("click", (event) => {
    event.stopPropagation();
    onClick();
  });
  return { el, priceEl: price };
}

function createClusterBubble(label: string, count: number, onClick: () => void): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  el.setAttribute("aria-label", `${label} ${count}개 단지 확대 보기`);
  Object.assign(el.style, {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    padding: "6px 11px",
    borderRadius: "9999px",
    backgroundColor: "#1d4ed8",
    border: "2px solid #ffffff",
    boxShadow: "0 3px 10px rgba(15, 23, 42, 0.28)",
    color: "#ffffff",
    fontSize: "12px",
    fontWeight: "700",
    whiteSpace: "nowrap",
    cursor: "pointer",
  });

  const nameSpan = document.createElement("span");
  nameSpan.textContent = label;

  const countSpan = document.createElement("span");
  countSpan.textContent = `${count}개`;
  Object.assign(countSpan.style, {
    backgroundColor: "rgba(255,255,255,0.22)",
    borderRadius: "9999px",
    padding: "1px 6px",
    fontSize: "11px",
    fontWeight: "800",
  });

  el.append(nameSpan, countSpan);
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return el;
}
