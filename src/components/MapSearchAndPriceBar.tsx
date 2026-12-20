import { Search, SlidersHorizontal, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { Apartment, Dataset } from "@/data/holdings";
import { holdingsForApartment, recentTradesForApartment } from "@/lib/holdings";

export interface PriceFilterRange {
  minEok?: number;
  maxEok?: number;
}

interface MapSearchAndPriceBarProps {
  data: Dataset;
  apartments: Apartment[];
  priceRange: PriceFilterRange;
  onPriceRangeChange: (next: PriceFilterRange) => void;
  onSelectApartment: (aptId: string) => void;
  onFocusLocation: (lat: number, lng: number, label: string) => void;
}

const PRICE_PRESETS: { label: string; min?: number; max?: number }[] = [
  { label: "전체", min: undefined, max: undefined },
  { label: "5억 이하", max: 5 },
  { label: "5~10억", min: 5, max: 10 },
  { label: "10~20억", min: 10, max: 20 },
  { label: "20~30억", min: 20, max: 30 },
  { label: "30억 이상", min: 30 },
];

/** 아파트명·지역·학교명 검색 + 호갱노노 스타일 가격 필터 바 */
export function MapSearchAndPriceBar({
  data,
  apartments,
  priceRange,
  onPriceRangeChange,
  onSelectApartment,
  onFocusLocation,
}: MapSearchAndPriceBarProps) {
  const [query, setQuery] = useState("");
  const [priceOpen, setPriceOpen] = useState(false);

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const matchedApts = apartments
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.address.toLowerCase().includes(q),
      )
      .slice(0, 8)
      .map((a) => {
        const recent = recentTradesForApartment(data, a.id)[0];
        const latest = holdingsForApartment(data, a.id)[0];
        const priceLabel = recent
          ? `${(recent.price / 10000).toFixed(1)}억`
          : latest
            ? `${latest.price}억`
            : "";
        return {
          kind: "apt" as const,
          id: a.id,
          title: a.name,
          subtitle: a.address,
          badge: priceLabel,
          lat: a.lat,
          lng: a.lng,
        };
      });

    return matchedApts;
  }, [query, apartments, data]);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;

    const firstApt = suggestions[0];
    if (firstApt) {
      onSelectApartment(firstApt.id);
      onFocusLocation(firstApt.lat, firstApt.lng, firstApt.title);
      setQuery("");
      return;
    }

    // 아파트 목록에 없는 지역·학교명도 카카오 Places/Geocoder로 검색
    const w = window as unknown as {
      kakao?: {
        maps?: {
          services?: {
            Places?: new () => {
              keywordSearch: (
                kw: string,
                cb: (
                  res: { place_name: string; address_name: string; y: string; x: string }[],
                  status: string,
                ) => void,
              ) => void;
            };
          };
        };
      };
    };
    const Places = w.kakao?.maps?.services?.Places;
    if (Places) {
      const ps = new Places();
      ps.keywordSearch(q, (res, status) => {
        if (status === "OK" && res[0]) {
          const item = res[0];
          onFocusLocation(Number(item.y), Number(item.x), item.place_name);
          setQuery("");
        }
      });
    }
  };

  const hasPriceFilter = priceRange.minEok !== undefined || priceRange.maxEok !== undefined;
  const priceChipLabel = hasPriceFilter
    ? `${priceRange.minEok ?? 0}억 ~ ${priceRange.maxEok !== undefined ? `${priceRange.maxEok}억` : "무제한"}`
    : "가격 필터";

  return (
    <div className="relative z-30 border-b bg-background px-3 py-2">
      <div className="flex items-center gap-1.5">
        <form onSubmit={handleSearchSubmit} className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="아파트, 지역 또는 학교명으로 검색"
            className="h-8 w-full rounded-lg border border-input bg-muted/50 pl-8 pr-7 text-xs text-foreground outline-none transition-colors focus:border-primary focus:bg-background"
          />
          {query && (
            <button
              type="button"
              aria-label="검색어 지우기"
              onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </form>

        <button
          type="button"
          onClick={() => setPriceOpen((v) => !v)}
          className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
            hasPriceFilter
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-background text-foreground hover:bg-accent"
          }`}
        >
          <SlidersHorizontal className="size-3.5" />
          <span>{priceChipLabel}</span>
        </button>
      </div>

      {suggestions.length > 0 && (
        <ul className="absolute inset-x-3 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg">
          {suggestions.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => {
                  onSelectApartment(s.id);
                  onFocusLocation(s.lat, s.lng, s.title);
                  setQuery("");
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-accent"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">{s.title}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{s.subtitle}</p>
                </div>
                {s.badge && (
                  <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                    {s.badge}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {priceOpen && (
        <div className="mt-2 rounded-xl border bg-card p-3 shadow-sm">
          <div className="flex flex-wrap gap-1.5">
            {PRICE_PRESETS.map((preset) => {
              const active =
                priceRange.minEok === preset.min && priceRange.maxEok === preset.max;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    onPriceRangeChange({ minEok: preset.min, maxEok: preset.max });
                    setPriceOpen(false);
                  }}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-foreground hover:bg-accent"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <div className="mt-2.5 flex items-center gap-2 text-xs">
            <input
              type="number"
              min={0}
              step={1}
              placeholder="최소(억)"
              value={priceRange.minEok ?? ""}
              onChange={(e) =>
                onPriceRangeChange({
                  ...priceRange,
                  minEok: e.target.value === "" ? undefined : Number(e.target.value),
                })
              }
              className="h-8 w-24 rounded-md border border-input bg-background px-2 text-xs"
            />
            <span className="text-muted-foreground">~</span>
            <input
              type="number"
              min={0}
              step={1}
              placeholder="최대(억)"
              value={priceRange.maxEok ?? ""}
              onChange={(e) =>
                onPriceRangeChange({
                  ...priceRange,
                  maxEok: e.target.value === "" ? undefined : Number(e.target.value),
                })
              }
              className="h-8 w-24 rounded-md border border-input bg-background px-2 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                onPriceRangeChange({});
                setPriceOpen(false);
              }}
              className="ml-auto text-[11px] font-semibold text-muted-foreground hover:text-foreground"
            >
              초기화
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
