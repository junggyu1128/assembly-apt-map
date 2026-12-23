import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Apartment, Dataset } from "@/data/holdings";
import type { Trade } from "@/lib/real-price";

export const PRICE_SLIDER_MAX_EOK = 100; // 100억은 최대(상한 없음)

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

  const holdingsByApt = new Map<string, Dataset["holdings"][number][]>();
  for (const h of data.holdings) {
    const arr = holdingsByApt.get(h.apartmentId);
    if (arr) arr.push(h);
    else holdingsByApt.set(h.apartmentId, [h]);
  }

  return apartments.filter((apt) => {
    const holdings = holdingsByApt.get(apt.id) ?? [];
    let priceEok: number | null = null;

    // 1) holdings.recentPrice (만원)
    const recentPrices = holdings
      .map((h) => h.recentPrice)
      .filter((p): p is number => typeof p === "number" && p > 0);
    if (recentPrices.length > 0) {
      priceEok = Math.max(...recentPrices) / 10000;
    }

    // 2) chartCacheMap에서 mergedIds 포함 가장 최신 거래가 (만원)
    if (priceEok === null && chartCacheMap) {
      const ids = apt.mergedIds?.length ? apt.mergedIds : [apt.id];
      let latestTrade: Trade | null = null;
      for (const id of ids) {
        const trades = chartCacheMap.get(id);
        if (!trades) continue;
        for (const t of trades) {
          if (t.price > 0 && (!latestTrade || t.date > latestTrade.date)) {
            latestTrade = t;
          }
        }
      }
      if (latestTrade) priceEok = latestTrade.price / 10000;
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
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [panelPos, setPanelPos] = useState<{ top: number; right: number; maxHeight: number }>({
    top: 108,
    right: 12,
    maxHeight: 420,
  });

  const isFiltered = value.minEok > 0 || value.maxEok < PRICE_SLIDER_MAX_EOK;
  const minPct = (value.minEok / PRICE_SLIDER_MAX_EOK) * 100;
  const maxPct = (value.maxEok / PRICE_SLIDER_MAX_EOK) * 100;
  const minOnTop = value.minEok >= PRICE_SLIDER_MAX_EOK - 5;

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const top = Math.max(12, Math.round(rect.bottom + 8));
    const right = Math.max(12, Math.round(window.innerWidth - rect.right));
    const maxHeight = Math.max(240, window.innerHeight - top - 16);
    setPanelPos({ top, right, maxHeight });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, updatePosition]);

  const thumbClass =
    "pointer-events-none absolute inset-0 h-full w-full touch-none appearance-none bg-transparent " +
    "[&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-primary [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-sm " +
    "[&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:size-5 [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-primary [&::-moz-range-thumb]:bg-white";

  // createPortal 로 body 최상단에 렌더링해 필터 칩·지도·시트 등 어떤 요소에도 가려지지 않도록 보장
  const popover =
    open && typeof document !== "undefined"
      ? createPortal(
          <>
            <div
              aria-hidden
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-[9990] bg-black/25"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="가격대 필터"
              style={{
                top: panelPos.top,
                right: panelPos.right,
                maxHeight: panelPos.maxHeight,
              }}
              className="fixed z-[9991] w-[min(320px,calc(100vw-24px))] overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-2xl"
            >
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
              <div className="relative mt-4 h-8 touch-none">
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
                  className={`${thumbClass} ${minOnTop ? "z-20" : "z-10"}`}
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
                  className={`${thumbClass} ${minOnTop ? "z-10" : "z-20"}`}
                />
              </div>

              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>0억</span>
                <span>50억</span>
                <span>최대(100억+)</span>
              </div>

              {/* xx억 이상 ~ xx억 이하 직접 입력 */}
              <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                <label className="flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1.5 text-xs">
                  <input
                    type="number"
                    min={0}
                    max={PRICE_SLIDER_MAX_EOK}
                    value={value.minEok}
                    onChange={(e) => {
                      const raw = e.target.value === "" ? 0 : Number(e.target.value);
                      const n = Math.max(0, Math.min(PRICE_SLIDER_MAX_EOK, Number.isFinite(raw) ? raw : 0));
                      onChange({ minEok: Math.min(n, value.maxEok), maxEok: value.maxEok });
                    }}
                    className="w-full bg-transparent text-right font-semibold text-foreground focus:outline-none"
                  />
                  <span className="shrink-0 text-muted-foreground">억 이상</span>
                </label>
                <span className="text-xs text-muted-foreground">~</span>
                <label className="flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1.5 text-xs">
                  <input
                    type="number"
                    min={0}
                    max={PRICE_SLIDER_MAX_EOK}
                    value={value.maxEok}
                    onChange={(e) => {
                      const raw = e.target.value === "" ? PRICE_SLIDER_MAX_EOK : Number(e.target.value);
                      const n = Math.max(
                        0,
                        Math.min(PRICE_SLIDER_MAX_EOK, Number.isFinite(raw) ? raw : PRICE_SLIDER_MAX_EOK),
                      );
                      onChange({ minEok: value.minEok, maxEok: Math.max(n, value.minEok) });
                    }}
                    className="w-full bg-transparent text-right font-semibold text-foreground focus:outline-none"
                  />
                  <span className="shrink-0 text-muted-foreground">억 이하</span>
                </label>
              </div>
              <p className="mt-1.5 text-[10px] text-muted-foreground">
                * 최대값(100억)으로 두면 100억 초과 단지까지 모두 포함됩니다.
              </p>

              {/* 빠른 프리셋 */}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {PRESETS.map((p) => {
                  const active = value.minEok === p.range.minEok && value.maxEok === p.range.maxEok;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => onChange(p.range)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-muted/60 text-foreground hover:bg-accent"
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setOpen(false)}
                className="mt-3 w-full rounded-lg bg-primary py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                적용 닫기
              </button>
            </div>
          </>,
          document.body,
        )
      : null;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
          isFiltered
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border bg-background text-foreground hover:bg-accent"
        }`}
      >
        <SlidersHorizontal className="size-3.5 shrink-0" />
        <span>{formatPriceRangeLabel(value)}</span>
      </button>
      {popover}
    </div>
  );
}
