import { Building2, MapPin, School, Search, TrainFront, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Apartment } from "@/data/holdings";
import { geocodeAddress, preloadKakao } from "@/components/KakaoMap";

export interface FocusLocation {
  lat: number;
  lng: number;
  label: string;
  level?: number;
  seq: number;
  /** 아파트 선택과 동시에 이동할 때 selectedId 유지용 */
  keepSelected?: boolean;
}

interface PlaceSuggestion {
  id: string;
  title: string;
  subtitle: string;
  kind: "apartment" | "subway" | "school" | "region" | "place";
  apartmentId?: string;
  lat: number;
  lng: number;
}

interface MapSearchBarProps {
  apartments: Apartment[];
  onSelectApartment: (apartmentId: string, coords?: { lat: number; lng: number; label: string }) => void;
  onMoveToLocation: (loc: FocusLocation) => void;
}

interface KakaoSearchPlace {
  id: string;
  place_name: string;
  address_name: string;
  road_address_name: string;
  category_group_code: string;
  x: string;
  y: string;
}

interface KakaoGeocodeItem {
  address_name: string;
  x: string;
  y: string;
}

interface KakaoServicesWindow {
  kakao?: {
    maps?: {
      services?: {
        Places: new () => {
          keywordSearch: (
            kw: string,
            cb: (res: KakaoSearchPlace[], status: string) => void,
            opts?: { size?: number },
          ) => void;
        };
        Geocoder: new () => {
          addressSearch: (
            addr: string,
            cb: (res: KakaoGeocodeItem[], status: string) => void,
          ) => void;
        };
        Status: { OK: string };
      };
    };
  };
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

function normalizeSearchText(s: string): string {
  return s
    .toLowerCase()
    .replace(/e[\s\-·]*편한세상|이[\s\-·]*편한세상/gu, "e편한세상")
    .replace(/i['’\s\-]*park|아이[\s\-·]*파크/gu, "아이파크")
    .replace(/the\s*#|더[\s\-·]*샾|더[\s\-·]*샵/gu, "더샵")
    .replace(/\s+/g, "")
    .trim();
}

function regionZoomLevel(name: string): number {
  const t = name.trim();
  if (/(?:동[0-9]*가?|읍|면|리)$/u.test(t)) return 5;
  if (/[구군]$/u.test(t)) return 6;
  if (/[시도]$/u.test(t)) return 8;
  return 5;
}

export function MapSearchBar({
  apartments,
  onSelectApartment,
  onMoveToLocation,
}: MapSearchBarProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [placeResults, setPlaceResults] = useState<PlaceSuggestion[]>([]);
  const [regionResults, setRegionResults] = useState<PlaceSuggestion[]>([]);
  const [loadingPlaces, setLoadingPlaces] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);
  const reqIdRef = useRef(0);

  // 1) DB 내 보유 아파트명 / 주소 즉시 매칭 (정확 일치 > 시작 일치 > 포함 순 정렬)
  const aptMatches = useMemo<PlaceSuggestion[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    const normQ = normalizeSearchText(q);

    const scored = apartments
      .map((a) => {
        const nameLow = a.name.toLowerCase();
        const hay = `${nameLow} ${a.address.toLowerCase()}`;
        const normHay = normalizeSearchText(hay);
        const normName = normalizeSearchText(a.name);
        const matched = tokens.every((t) => hay.includes(t) || normHay.includes(normalizeSearchText(t)));
        if (!matched) return null;

        let score = 0;
        if (normName === normQ) score += 100;
        else if (normName.startsWith(normQ)) score += 60;
        else if (normName.includes(normQ)) score += 40;
        if (isValidKoreaCoord(a.lat, a.lng)) score += 10;

        return { apt: a, score };
      })
      .filter((x): x is { apt: Apartment; score: number } => x !== null)
      .sort((x, y) => y.score - x.score || x.apt.name.localeCompare(y.apt.name, "ko"))
      .slice(0, 6);

    return scored.map(({ apt: a }) => ({
      id: `apt-${a.id}`,
      title: a.name,
      subtitle: a.address,
      kind: "apartment" as const,
      apartmentId: a.id,
      lat: a.lat,
      lng: a.lng,
    }));
  }, [apartments, query]);

  // 2) 카카오 Geocoder(지역 중심 좌표) + Places API(지하철역·학교·장소) 검색
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setPlaceResults([]);
      setRegionResults([]);
      setLoadingPlaces(false);
      return;
    }

    const myReqId = ++reqIdRef.current;
    const timer = setTimeout(() => {
      const kakao = (window as unknown as KakaoServicesWindow).kakao;
      if (!kakao?.maps?.services) {
        setPlaceResults([]);
        setRegionResults([]);
        setLoadingPlaces(false);
        return;
      }

      const okStatus = kakao.maps.services.Status.OK;
      let pending = 0;
      const doneOne = () => {
        pending -= 1;
        if (reqIdRef.current === myReqId && pending <= 0) setLoadingPlaces(false);
      };

      setLoadingPlaces(true);

      // (a) 지역명·법정동·주소 검색: 랜덤 상가 대신 정확한 행정구역 중심 좌표 확보
      if (kakao.maps.services.Geocoder) {
        pending += 1;
        new kakao.maps.services.Geocoder().addressSearch(q, (result, status) => {
          if (reqIdRef.current !== myReqId) return;
          if (status !== okStatus || !Array.isArray(result)) {
            setRegionResults([]);
          } else {
            const mapped: PlaceSuggestion[] = result
              .slice(0, 2)
              .map((item, idx) => ({
                id: `region-${idx}-${item.address_name}`,
                title: item.address_name,
                subtitle: "행정구역·주소 위치로 이동",
                kind: "region" as const,
                lat: Number(item.y),
                lng: Number(item.x),
              }))
              .filter((r) => isValidKoreaCoord(r.lat, r.lng));
            setRegionResults(mapped);
          }
          doneOne();
        });
      }

      // (b) 지하철역·학교·키워드 장소 검색
      if (kakao.maps.services.Places) {
        pending += 1;
        new kakao.maps.services.Places().keywordSearch(
          q,
          (result, status) => {
            if (reqIdRef.current !== myReqId) return;
            if (status !== okStatus || !Array.isArray(result)) {
              setPlaceResults([]);
            } else {
              const mapped: PlaceSuggestion[] = result
                .map((item) => {
                  const code = item.category_group_code;
                  const kind: PlaceSuggestion["kind"] =
                    code === "SW8" ? "subway" : code === "SC4" ? "school" : "place";
                  return {
                    id: `place-${item.id}`,
                    title: item.place_name,
                    subtitle: item.road_address_name || item.address_name,
                    kind,
                    lat: Number(item.y),
                    lng: Number(item.x),
                  };
                })
                .filter((p) => isValidKoreaCoord(p.lat, p.lng));

              // 지하철역/학교를 일반 상가보다 위로 정렬
              mapped.sort((a, b) => {
                const rank = (k: PlaceSuggestion["kind"]) =>
                  k === "subway" ? 0 : k === "school" ? 1 : 2;
                return rank(a.kind) - rank(b.kind);
              });
              setPlaceResults(mapped.slice(0, 6));
            }
            doneOne();
          },
          { size: 8 },
        );
      }

      if (pending === 0) setLoadingPlaces(false);
    }, 220);

    return () => clearTimeout(timer);
  }, [query]);

  // 바깥 클릭 시 드롭다운 닫기
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  // DB 보유단지 이름과 동일한 외부 카카오 장소 중복 항목 제거 (잘못된 타지역 동명 단지 오클릭 방지)
  const aptNormNames = useMemo(
    () => new Set(aptMatches.map((a) => normalizeSearchText(a.title))),
    [aptMatches],
  );
  const filteredPlaces = useMemo(
    () =>
      placeResults.filter(
        (p) =>
          p.kind === "subway" ||
          p.kind === "school" ||
          !aptNormNames.has(normalizeSearchText(p.title)),
      ),
    [placeResults, aptNormNames],
  );

  const combined = [...aptMatches, ...regionResults, ...filteredPlaces];

  const handleSelect = async (item: PlaceSuggestion) => {
    setOpen(false);
    setQuery(item.title);
    inputRef.current?.blur();

    if (item.apartmentId) {
      let targetLat = item.lat;
      let targetLng = item.lng;
      // DB 좌표가 비어 있거나 한국 영역 밖이면 카카오 지오코딩으로 실제 좌표 재확인
      if (!isValidKoreaCoord(targetLat, targetLng)) {
        try {
          const resolved = await geocodeAddress(item.subtitle, item.title);
          if (resolved && isValidKoreaCoord(resolved.lat, resolved.lng)) {
            targetLat = resolved.lat;
            targetLng = resolved.lng;
          }
        } catch {
          // 폴백 실패 시 아파트 상세만 오픈
        }
      }
      if (isValidKoreaCoord(targetLat, targetLng)) {
        onSelectApartment(item.apartmentId, { lat: targetLat, lng: targetLng, label: item.title });
      } else {
        onSelectApartment(item.apartmentId);
      }
      return;
    }

    if (!isValidKoreaCoord(item.lat, item.lng)) return;
    seqRef.current += 1;
    onMoveToLocation({
      lat: item.lat,
      lng: item.lng,
      label: item.title,
      level:
        item.kind === "subway" || item.kind === "school"
          ? 4
          : item.kind === "region"
            ? regionZoomLevel(item.title)
            : 5,
      seq: seqRef.current,
    });
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => {
            preloadKakao();
            setOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder="아파트·지역·지하철·학교 검색"
          aria-label="아파트명, 지역명, 지하철역, 학교명 검색"
          className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setPlaceResults([]);
              setRegionResults([]);
            }}
            aria-label="검색어 지우기"
            className="absolute right-2 rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {open && query.trim().length > 0 && (
        <div className="absolute left-0 right-0 top-10 z-[9980] max-h-72 overflow-y-auto rounded-xl border border-border bg-card shadow-2xl">
          {combined.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-muted-foreground">
              {loadingPlaces ? "검색 중…" : "일치하는 아파트·지역·역·학교가 없습니다."}
            </div>
          ) : (
            <ul className="divide-y divide-border/60">
              {combined.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      void handleSelect(item);
                    }}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-accent"
                  >
                    {item.kind === "apartment" && <Building2 className="size-4 shrink-0 text-primary" />}
                    {item.kind === "subway" && <TrainFront className="size-4 shrink-0 text-emerald-600" />}
                    {item.kind === "school" && <School className="size-4 shrink-0 text-amber-600" />}
                    {(item.kind === "place" || item.kind === "region") && (
                      <MapPin className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-foreground">
                        {item.title}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {item.subtitle}
                      </span>
                    </span>
                    <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                      {item.kind === "apartment"
                        ? "보유단지"
                        : item.kind === "subway"
                          ? "지하철"
                          : item.kind === "school"
                            ? "학교"
                            : item.kind === "region"
                              ? "지역"
                              : "장소"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
