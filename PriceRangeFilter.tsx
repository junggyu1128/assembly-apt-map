import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import type { Apartment, Dataset } from "@/data/holdings";
import type { Trade } from "@/lib/real-price";

export const PRICE_SLIDER_MAX_EOK = 100; // 100억 이상은 무제한(최대)

export interface PriceRange {
  minEok: number; // 0 ~ PRICE_SLIDER_MAX_EOK
  maxEok: number; // 0 ~ PRICE_SLIDER_MAX_EOK (PRICE_SLIDER_MAX_EOK이면 상한 없음)
}

export const DEFAULT_PRICE_RANGE: PriceRange = {
  minEok: 0,
  maxEok: PRICE_SLIDER_MAX_EOK,
};

export function formatPriceRangeLabel(range: PriceRange): string {
  const hasMin = range.minEok > 0;
  const hasMax = range.maxEok < PRICE_SLIDER_MAX_EOK;
  if (!hasMin && !hasMax) return "가격 전체";
  if (hasMin && !hasMax) return `${range.minEok}억 이상`;
  if (!hasMin && hasMax) return `${range.maxEok}억 이하`;
  return `${range.minEok}억 ~ ${range.maxEok}억`;
}

/**
 * 아파트의 대표 가격(최신 실거래가 우선, 없으면 차트 캐시 최신 거래가, 없으면 신고가)을 억원 단위로 계산해
 * 가격 범위(minEok ~ maxEok)에 해당하는 아파트만 필터링합니다.
 */
export function filterApartmentsByPriceRange(
  data: Dataset,
  apartments: Apartment[],
  range: PriceRange,
  chartCacheMap?: Map<string, Trade[]>,
): Apartment[] {
  const hasMin = range.minEok > 0;
  const hasMax = range.maxEok < PRICE_SLIDER_MAX_EOK;
  if (!hasMin && !hasMax) return apartments;

  return apartments.filter((apt) => {
    const holdings = data.holdings.filter((h) => h.apartmentId === apt.id);
    // 1) holdings.recentPrice (만원)
    let priceEok: number | null = null;
    const recentPrices = holdings
      .map((h) => h.recentPrice)
      .filter((p): p is number => typeof p === "number" && p > 0);
    if (recentPrices.length > 0) {
      priceEok = Math.max(...recentPrices) / 10000;
    }
    // 2) chartCacheMap 최신 거래가 (만원)
    if (priceEok === null && chartCacheMap) {
      const trades = chartCacheMap.get(apt.id);
      if (trades && trades.length > 0) {
        const latest = trades[trades.length - 1];
        if (latest && latest.price > 0) priceEok = latest.price / 10000;
      }
    }
    // 3) 신고가(price, 억원 단위) 폴백
    if (priceEok === null) {
      const declared = holdings.map((h) => h.price).filter((p) => Number.isFinite(p) && p > 0);
      if (declared.length > 0) priceEok = Math.max(...declared);
    }
    if (priceEok === null) return false;
    if (hasMin && priceEok < range.minEok) return false;
    if (hasMax && priceEok > range.maxEok) return false;
    return true;
  });
}

interface PriceRangeFilterProps {
  value: PriceRange;
  onChange: (next: PriceRange) => void;
}

const PRESETS: { label: string; range: PriceRange }[] = [
  { label: "전체", range: { minEok: 0, maxEok: PRICE_SLIDER_MAX_EOK } },
  { label: "5억 이하", range: { minEok: 0, maxEok: 5 } },
  { label: "10억 이하", range: { minEok: 0, maxEok: 10 } },
  { label: "10~20억", range: { minEok: 10, maxEok: 20 } },
  { label: "20~30억", range: { minEok: 20, maxEok: 30 } },
  { label: "30억 이상", range: { minEok: 30, maxEok: PRICE_SLIDER_MAX_EOK } },
];

export function PriceRangeFilter({ value, onChange }: PriceRangeFilterProps) {
  const [open, setOpen] = useState(false);
  const isFiltered = value.minEok > 0 || value.maxEok < PRICE_SLIDER_MAX_EOK;

  const minPct = (value.minEok / PRICE_SLIDER_MAX_EOK) * 100;
  const maxPct = (value.maxEok / PRICE_SLIDER_MAX_EOK) * 100;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
          isFiltered
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border bg-background text-foreground hover:bg-accent"
        }`}
      >
        <SlidersHorizontal className="size-3.5" />
        <span>{formatPriceRangeLabel(value)}</span>
      </button>

      {open && (
        <div className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-border bg-card p-4 shadow-xl sm:w-80">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-foreground">가격대 필터</span>
            <button
              type="button"
              onClick={() => onChange(DEFAULT_PRICE_RANGE)}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="size-3" />
              초기화
            </button>
          </div>

          <p className="mt-1 text-base font-extrabold text-primary">
            {formatPriceRangeLabel(value)}
          </p>

          {/* 호갱노노 스타일 듀얼 레인지 슬라이더 (0 ~ 최대) */}
          <div className="relative mt-4 h-7">
            <div className="absolute left-0 right-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-muted" />
            <div
              className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-primary"
              style={{ left: `${minPct}%`, right: `${100 - maxPct}%` }}
            />
            <input
              type="range"
              min={0}
              max={PRICE_SLIDER_MAX_EOK}
              step={1}
              value={value.minEok}
              aria-label="최소 가격(억)"
              onChange={(e) => {
                const nextMin = Math.min(Number(e.target.value), value.maxEok);
                onChange({ ...value, minEok: nextMin });
              }}
              className="pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-primary [&::-webkit-slider-thumb]:bg-white"
            />
            <input
              type="range"
              min={0}
              max={PRICE_SLIDER_MAX_EOK}
              step={1}
              value={value.maxEok}
              aria-label="최대 가격(억)"
              onChange={(e) => {
                const nextMax = Math.max(Number(e.target.value), value.minEok);
                onChange({ ...value, maxEok: nextMax });
              }}
              className="pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-primary [&::-webkit-slider-thumb]:bg-white"
            />
          </div>

          <div className="flex justify-between text-[10px] text-muted-foreground">
            <span>0억</span>
            <span>50억</span>
            <span>최대(100억+)</span>
          </div>

          {/* xx억 이상 ~ xx억 이하 직접 입력 */}
          <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <label className="flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs">
              <input
                type="number"
                min={0}
                max={PRICE_SLIDER_MAX_EOK}
                value={value.minEok}
                onChange={(e) => {
                  const n = Math.max(0, Math.min(PRICE_SLIDER_MAX_EOK, Number(e.target.value) || 0));
                  onChange({ minEok: Math.min(n, value.maxEok), maxEok: value.maxEok });
                }}
                className="w-full bg-transparent text-right font-semibold text-foreground focus:outline-none"
              />
              <span className="shrink-0 text-muted-foreground">억 이상</span>
            </label>
            <span className="text-xs text-muted-foreground">~</span>
            <label className="flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs">
              <input
                type="number"
                min={0}
                max={PRICE_SLIDER_MAX_EOK}
                value={value.maxEok}
                onChange={(e) => {
                  const n = Math.max(0, Math.min(PRICE_SLIDER_MAX_EOK, Number(e.target.value) || PRICE_SLIDER_MAX_EOK));
                  onChange({ minEok: value.minEok, maxEok: Math.max(n, value.minEok) });
                }}
                className="w-full bg-transparent text-right font-semibold text-foreground focus:outline-none"
              />
              <span className="shrink-0 text-muted-foreground">억 이하</span>
            </label>
          </div>

          {/* 빠른 프리셋 */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => onChange(p.range)}
                className="rounded-md border border-border bg-muted/60 px-2 py-1 text-[11px] font-medium text-foreground hover:bg-accent"
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            className="mt-3 w-full rounded-lg bg-primary py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
          >
            적용 닫기
          </button>
        </div>
      )}
    </div>
  );
}
