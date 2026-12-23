import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Apartment, Dataset } from "@/data/holdings";
import { bubblePrice, formatBubbleApartmentName } from "@/lib/holdings";
import { chartCacheQuery } from "@/lib/holdings-data";

// 카카오 JavaScript 키는 공개용(publishable) 키라 코드에 둡니다.
const KAKAO_JS_KEY = "cc3a79ad2588a0170606561b35bdd664";
const SDK_URL = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${KAKAO_JS_KEY}&autoload=false&libraries=services`;

type KakaoLatLng = object;
interface KakaoBounds {
  extend(latlng: KakaoLatLng): void;
}
interface KakaoLatLngObj {
  getLat(): number;
  getLng(): number;
}
interface KakaoMapInstance {
  setBounds(bounds: KakaoBounds, pt?: number, pr?: number, pb?: number, pl?: number): void;
  panTo(latlng: KakaoLatLng): void;
  setCenter(latlng: KakaoLatLng): void;
  getCenter(): KakaoLatLngObj;
  getLevel(): number;
  setLevel(level: number): void;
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
        // 같은 구/군(또는 세종시) 내 결과만 후보로 삼아 타 지역 오매칭을 막습니다.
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

/**
 * 주소와 단지명으로 위도·경도를 찾습니다.
 * 법정동까지만 있는 주소라도 단지명이 있으면 카카오 장소(키워드) 검색으로 실제 아파트 좌표를 우선 찾고,
 * 찾지 못하면 행정구역 주소 좌표로 대체합니다.
 */
export { isGenericApartmentName };

/**
 * 아파트명이 '부림동 아파트', '별양동 아파트'처럼 주소명만 적힌 경우,
 * 주소 좌표 반경 내 실제 아파트 단지를 카카오 장소 검색으로 찾아 실제 단지명과 좌표를 반환합니다.
 */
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

  // 주소 + (지번이 이름에 있으면 포함) 기반으로 실제 아파트 단지만 엄격하게 검색 (주민센터 등 관공서 제외)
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

function loadKakao(): Promise<KakaoNamespace> {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<KakaoNamespace>((resolve, reject) => {
    const ready = () => {
      const kakao = window.kakao;
      if (!kakao) return reject(new Error("Kakao SDK unavailable"));
      kakao.maps.load(() => resolve(kakao));
    };
    if (window.kakao) return ready();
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

interface KakaoMapProps {
  data: Dataset;
  /** 필터에 맞아 지도에 보여 줄 아파트 */
  shown: Apartment[];
  selectedId: string | null;
  visible: boolean;
  onSelect: (id: string | null) => void;
  /** 검색창에서 지역·지하철역·학교 선택 시 지도 이동용 좌표 */
  focusLocation?: { lat: number; lng: number; level?: number; seq: number } | null;
}

export function KakaoMap({ data, shown, selectedId, visible, onSelect, focusLocation }: KakaoMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<KakaoMapInstance | null>(null);
  const kakaoRef = useRef<KakaoNamespace | null>(null);
  const { data: chartCacheMap } = useQuery(chartCacheQuery);
  const chartCacheRef = useRef(chartCacheMap);
  chartCacheRef.current = chartCacheMap;
  const bubblesRef = useRef(
    new Map<string, { el: HTMLElement; priceEl: HTMLElement; overlay: KakaoOverlay; lat: number; lng: number }>(),
  );
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const focusLocationRef = useRef(focusLocation);
  focusLocationRef.current = focusLocation;
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  // 카카오는 지금 열려 있는 주소로 등록 여부를 확인하므로, 실패 시 그 주소를 그대로 보여줍니다.
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    const bubbles = bubblesRef.current;

    loadKakao()
      .then((kakao) => {
        const container = containerRef.current;
        if (cancelled || !container) return;
        // 최초 진입 시 서울 강남구 청담동(청담역·청담사거리 일대)이 정중앙에 오도록 설정
        const cheongdamCenter = new kakao.maps.LatLng(37.5197, 127.0535);
        const map = new kakao.maps.Map(container, {
          center: cheongdamCenter,
          level: 5,
        });
        // 북한·중국·일본이 보이지 않도록 최대 축소 레벨을 대한민국 권역(12)으로 제한
        map.setMaxLevel?.(12);

        const clampToKorea = () => {
          const level = map.getLevel();
          if (level > 12) map.setLevel(12);
          const c = map.getCenter();
          const lat = c.getLat();
          const lng = c.getLng();
          const clampedLat = Math.min(38.55, Math.max(33.1, lat));
          const clampedLng = Math.min(130.9, Math.max(125.0, lng));
          if (Math.abs(lat - clampedLat) > 0.001 || Math.abs(lng - clampedLng) > 0.001) {
            map.setCenter(new kakao.maps.LatLng(clampedLat, clampedLng));
          }
        };

        const koreaApts = data.apartments.filter(
          (a) =>
            a.lat >= 33.0 &&
            a.lat <= 38.65 &&
            a.lng >= 124.5 &&
            a.lng <= 131.0 &&
            !isGenericApartmentName(a.name, a.address),
        );
        const bounds = new kakao.maps.LatLngBounds();
        const displayCoords = spreadOverlappingCoords(koreaApts);

        for (const apt of koreaApts) {
          const coords = displayCoords.get(apt.id) ?? { lat: apt.lat, lng: apt.lng };
          const position = new kakao.maps.LatLng(coords.lat, coords.lng);
          bounds.extend(position);
          const aptHoldings = data.holdings.filter((h) => h.apartmentId === apt.id);
          const isMuted =
            aptHoldings.length > 0 &&
            aptHoldings.every((h) => h.status === "매도" || h.status === "퇴직 시 보유");
          const { el, priceEl } = createBubble(
            apt,
            bubblePrice(data, apt.id, chartCacheRef.current),
            isMuted,
            () => onSelectRef.current(apt.id),
          );
          const overlay = new kakao.maps.CustomOverlay({
            position,
            content: el,
            yAnchor: 1.18,
            clickable: true,
          });
          overlay.setMap(map);
          bubbles.set(apt.id, { el, priceEl, overlay, lat: coords.lat, lng: coords.lng });
        }

        // 최초 진입 시 청담동 중심 뷰를 유지하기 위해 전체 fitBounds는 호출하지 않습니다.
        kakao.maps.event.addListener(map, "dragend", clampToKorea);
        kakao.maps.event.addListener(map, "zoom_changed", clampToKorea);
        kakao.maps.event.addListener(map, "click", () => onSelectRef.current(null));
        kakaoRef.current = kakao;
        mapRef.current = map;
        // 컨테이너 레이아웃 확정 직후 중심 좌표가 어긋나지 않도록 청담동으로 재고정
        const recenterCheongdam = () => {
          if (cancelled || mapRef.current !== map) return;
          map.relayout();
          // 공유 링크(apt=)나 검색 이동으로 이미 특정 위치로 간 경우에는 청담동으로 덮어쓰지 않음
          if (!selectedIdRef.current && !focusLocationRef.current) {
            map.setCenter(cheongdamCenter);
            map.setLevel(5);
          }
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
      mapRef.current = null;
    };
  }, [attempt, data]);

  // 20년 실거래가 차트 캐시가 로드되면 말풍선 가격('실거래 없음' -> 최신 실거래가)을 즉시 갱신합니다.
  useEffect(() => {
    if (!chartCacheMap) return;
    for (const [id, { el, priceEl }] of bubblesRef.current) {
      const nextText = bubblePrice(data, id, chartCacheMap);
      if (priceEl.textContent !== nextText) {
        priceEl.textContent = nextText;
        const apt = data.apartments.find((a) => a.id === id);
        if (apt) el.setAttribute("aria-label", `${apt.name} ${nextText} 상세 보기`);
      }
    }
  }, [chartCacheMap, data, status]);

  // 필터: 지도를 다시 만들지 않고 말풍선만 켜고 끕니다.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const ids = new Set(shown.map((a) => a.id));
    for (const [id, { overlay }] of bubblesRef.current) overlay.setMap(ids.has(id) ? map : null);
  }, [shown, status]);

  // 선택된 말풍선 강조 + 지도 이동 (선택 해제 시에는 현재 위치 유지)
  const prevSelectedRef = useRef<string | null>(null);
  useEffect(() => {
    for (const [id, { el, overlay }] of bubblesRef.current) {
      const selected = id === selectedId;
      const isMuted = el.dataset["sold"] === "true";
      el.dataset["selected"] = String(selected);
      overlay.setZIndex(selected ? 10 : 1);
      el.style.transform = selected ? "scale(0.75)" : "scale(0.67)";
      el.style.backgroundColor = isMuted ? "#64748b" : "#2563eb";
      el.style.border = selected
        ? "2px solid #0f172a"
        : isMuted
          ? "1px solid #475569"
          : "1px solid #1d4ed8";
    }
    const target = selectedId ? bubblesRef.current.get(selectedId) : undefined;
    const kakao = kakaoRef.current;
    if (selectedId && selectedId !== prevSelectedRef.current && target && kakao && mapRef.current) {
      mapRef.current.panTo(new kakao.maps.LatLng(target.lat, target.lng));
    }
    prevSelectedRef.current = selectedId;
  }, [selectedId, status, data]);

  // 검색창에서 지역·지하철역·학교 선택 시 해당 좌표로 이동
  useEffect(() => {
    if (!focusLocation || !mapRef.current || !kakaoRef.current) return;
    const pos = new kakaoRef.current.maps.LatLng(focusLocation.lat, focusLocation.lng);
    if (typeof focusLocation.level === "number") {
      mapRef.current.setLevel(focusLocation.level);
    }
    mapRef.current.panTo(pos);
  }, [focusLocation]);

  // 탭 전환으로 다시 보일 때 지도 크기 재계산
  useEffect(() => {
    if (!visible) return;
    const raf = requestAnimationFrame(() => {
      mapRef.current?.relayout();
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
                    {bubblePrice(data, apt.id, chartCacheMap)}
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

  // 보유중: 파란색 계열 / 매도완료(퇴직 시 보유 포함): 회색 계열 + 2/3 축소 크기
  const isSelected = el.dataset["selected"] === "true";
  Object.assign(el.style, {
    display: "inline-flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: "3px 6px",
    gap: "1px",
    borderRadius: "7px",
    lineHeight: "1.15",
    backgroundColor: isMuted ? "#64748b" : "#2563eb",
    border: isMuted ? "1px solid #475569" : "1px solid #1d4ed8",
    boxShadow: "0 2px 6px rgba(15, 23, 42, 0.22)",
    color: "#ffffff",
    opacity: "1",
    visibility: "visible",
    cursor: "pointer",
    whiteSpace: "nowrap",
    transform: isSelected ? "scale(0.74)" : "scale(0.67)",
    transformOrigin: "50% 100%",
  });

  const name = document.createElement("span");
  name.className = "price-bubble-name";
  name.textContent = formatBubbleApartmentName(apt.name, apt.address) || apt.name;
  Object.assign(name.style, {
    display: "block",
    fontSize: "9px",
    fontWeight: "600",
    color: isMuted ? "#e2e8f0" : "#dbeafe",
    maxWidth: "84px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  });

  const price = document.createElement("span");
  price.className = "price-bubble-price";
  price.textContent = priceText || "실거래 없음";
  Object.assign(price.style, {
    display: "block",
    fontSize: "10px",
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
