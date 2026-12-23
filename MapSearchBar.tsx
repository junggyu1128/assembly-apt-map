import { Building2, MapPin, School, Search, TrainFront, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Apartment } from "@/data/holdings";

export interface FocusLocation {
  lat: number;
  lng: number;
  label: string;
  level?: number;
  seq: number;
}

interface PlaceSuggestion {
  id: string;
  title: string;
  subtitle: string;
  kind: "apartment" | "subway" | "school" | "place";
  apartmentId?: string;
  lat: number;
  lng: number;
}

interface MapSearchBarProps {
  apartments: Apartment[];
  onSelectApartment: (apartmentId: string) => void;
  onMoveToLocation: (loc: FocusLocation) => void;
}

export function MapSearchBar({
  apartments,
  onSelectApartment,
  onMoveToLocation,
}: MapSearchBarProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [placeResults, setPlaceResults] = useState<PlaceSuggestion[]>([]);
  const [loadingPlaces, setLoadingPlaces] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const seqRef = useRef(0);

  // 1) DB 내 보유 아파트명 / 주소 즉시 매칭
  const aptMatches = useMemo<PlaceSuggestion[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    return apartments
      .filter((a) => {
        const hay = `${a.name} ${a.address}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 6)
      .map((a) => ({
        id: `apt-${a.id}`,
        title: a.name,
        subtitle: a.address,
        kind: "apartment" as const,
        apartmentId: a.id,
        lat: a.lat,
        lng: a.lng,
      }));
  }, [apartments, query]);

  // 2) 카카오 Places API로 지역명·지하철역·학교명 검색 (디바운스 220ms)
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setPlaceResults([]);
      setLoadingPlaces(false);
      return;
    }
    const timer = setTimeout(() => {
      const kakao = (window as unknown as {
        kakao?: {
          maps?: {
            services?: {
              Places: new () => {
                keywordSearch: (
                  kw: string,
                  cb: (
                    res: {
                      id: string;
                      place_name: string;
                      address_name: string;
                      road_address_name: string;
                      category_group_code: string;
                      x: string;
                      y: string;
                    }[],
                    status: string,
                  ) => void,
                  opts?: { size?: number },
                ) => void;
              };
              Status: { OK: string };
            };
          };
        };
      }).kakao;

      if (!kakao?.maps?.services?.Places) {
        setPlaceResults([]);
        return;
      }

      setLoadingPlaces(true);
      new kakao.maps.services.Places().keywordSearch(
        q,
        (result, status) => {
          setLoadingPlaces(false);
          if (status !== kakao.maps!.services!.Status.OK || !Array.isArray(result)) {
            setPlaceResults([]);
            return;
          }
          const mapped: PlaceSuggestion[] = result.slice(0, 6).map((item) => {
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
          });
          setPlaceResults(mapped.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)));
        },
        { size: 8 },
      );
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

  const combined = [...aptMatches, ...placeResults];

  const handleSelect = (item: PlaceSuggestion) => {
    setOpen(false);
    setQuery(item.title);
    if (item.apartmentId) {
      onSelectApartment(item.apartmentId);
    } else {
      seqRef.current += 1;
      onMoveToLocation({
        lat: item.lat,
        lng: item.lng,
        label: item.title,
        level: item.kind === "subway" || item.kind === "school" ? 4 : 5,
        seq: seqRef.current,
      });
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder="아파트명, 지역명, 지하철역, 학교명 검색"
          aria-label="아파트명, 지역명, 지하철역, 학교명 검색"
          className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setPlaceResults([]);
            }}
            aria-label="검색어 지우기"
            className="absolute right-2 rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {open && query.trim().length > 0 && (
        <div className="absolute left-0 right-0 top-10 z-50 max-h-72 overflow-y-auto rounded-xl border border-border bg-card shadow-lg">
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
                    onClick={() => handleSelect(item)}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-accent"
                  >
                    {item.kind === "apartment" && <Building2 className="size-4 shrink-0 text-primary" />}
                    {item.kind === "subway" && <TrainFront className="size-4 shrink-0 text-emerald-600" />}
                    {item.kind === "school" && <School className="size-4 shrink-0 text-amber-600" />}
                    {item.kind === "place" && <MapPin className="size-4 shrink-0 text-muted-foreground" />}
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
                            : "지역/장소"}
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
