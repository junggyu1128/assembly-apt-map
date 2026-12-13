import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Apartment } from "@/data/holdings";
import { formatPrice, formatPyeong, type HoldingDetail } from "@/lib/holdings";
import { fetchApartmentTradeHistory } from "@/lib/trade-history.functions";

interface ApartmentPriceChartProps {
  apartment: Apartment;
  holdings: HoldingDetail[];
}

interface ChartPoint {
  date: string;
  ts: number;
  label: string;
  tradePrice?: number;
  tradeArea?: number;
  memberLabel?: string;
  memberPrice?: number;
}

function toTimestamp(dateStr: string): number {
  const t = Date.parse(dateStr);
  return Number.isFinite(t) ? t : 0;
}

function formatShortYearMonth(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const yy = String(d.getUTCFullYear()).slice(2);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${yy}.${mm}`;
}

export function ApartmentPriceChart({ apartment, holdings }: ApartmentPriceChartProps) {
  const runFetch = useServerFn(fetchApartmentTradeHistory);

  const memberAreas = useMemo(() => {
    const unique = [...new Set(holdings.map((h) => Math.round(h.area)))].sort((a, b) => a - b);
    return unique;
  }, [holdings]);

  const [selectedArea, setSelectedArea] = useState<number | null>(() => memberAreas[0] ?? null);

  useEffect(() => {
    setSelectedArea(memberAreas[0] ?? null);
  }, [apartment.id, memberAreas]);

  const { data, isPending } = useQuery({
    queryKey: ["apt-trade-history-20y", apartment.id, apartment.name, apartment.address],
    queryFn: () =>
      runFetch({
        data: {
          apartmentName: apartment.name,
          address: apartment.address,
        },
      }),
    staleTime: 1000 * 60 * 60 * 6,
  });

  const allTrades = data?.trades ?? [];

  const filteredTrades = useMemo(() => {
    if (selectedArea === null) return allTrades;
    return allTrades.filter((t) => Math.abs(Math.round(t.area) - selectedArea) <= 8);
  }, [allTrades, selectedArea]);

  const filteredHoldings = useMemo(() => {
    if (selectedArea === null) return holdings;
    return holdings.filter((h) => Math.abs(Math.round(h.area) - selectedArea) <= 8);
  }, [holdings, selectedArea]);

  const { chartData, memberMarkers, domainMin, domainMax, yMin, yMax } = useMemo(() => {
    const points: ChartPoint[] = [];
    const allPrices: number[] = [];

    for (const t of filteredTrades) {
      const ts = toTimestamp(t.date);
      if (!ts) continue;
      const p = Number((t.price / 10000).toFixed(2));
      allPrices.push(p);
      points.push({
        date: t.date,
        ts,
        label: `${t.date} 실거래 (${formatPyeong(t.area)})`,
        tradePrice: p,
        tradeArea: t.area,
      });
    }

    const markers: {
      id: string;
      ts: number;
      date: string;
      price: number;
      memberName: string;
    }[] = [];

    for (const h of filteredHoldings) {
      const ts = toTimestamp(h.date);
      if (!ts) continue;
      const p = Number(h.price.toFixed(2));
      allPrices.push(p);
      markers.push({
        id: h.id,
        ts,
        date: h.date,
        price: p,
        memberName: h.member.name,
      });
      points.push({
        date: h.date,
        ts,
        label: `${h.date} ${h.member.name} (${h.status})`,
        memberLabel: `${h.member.name} (${h.status})`,
        memberPrice: p,
      });
    }

    points.sort((a, b) => a.ts - b.ts);

    const allTs = points.map((p) => p.ts);
    const minTs = allTs.length > 0 ? Math.min(...allTs) - 1000 * 60 * 60 * 24 * 60 : 0;
    const maxTs = allTs.length > 0 ? Math.max(...allTs) + 1000 * 60 * 60 * 24 * 60 : 0;

    // 낮은 신고가액도 Y축 범위 안에 반드시 포함되도록 최소·최대 여백 계산
    const rawMin = allPrices.length > 0 ? Math.min(...allPrices) : 0;
    const rawMax = allPrices.length > 0 ? Math.max(...allPrices) : 10;
    const pad = Math.max((rawMax - rawMin) * 0.15, 0.5);
    const calcYMin = Math.max(0, Number((rawMin - pad).toFixed(1)));
    const calcYMax = Number((rawMax + pad).toFixed(1));

    return {
      chartData: points,
      memberMarkers: markers,
      domainMin: minTs,
      domainMax: maxTs,
      yMin: calcYMin,
      yMax: calcYMax,
    };
  }, [filteredTrades, filteredHoldings]);

  return (
    <section aria-label="실거래가 추이 및 의원 신고가 비교" className="mt-4 rounded-xl border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-foreground">실거래가 추이 · 의원 신고가 비교</h3>
          <p className="text-[11px] text-muted-foreground">
            최근 20년 국토부 실거래가(파란선)와 국회의원 보유 신고가
          </p>
        </div>

        {memberAreas.length > 1 && (
          <div className="flex flex-wrap gap-1">
            {memberAreas.map((sqm) => (
              <button
                key={sqm}
                type="button"
                onClick={() => setSelectedArea(sqm)}
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  selectedArea === sqm
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-secondary-foreground"
                }`}
              >
                {formatPyeong(sqm)}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 범례 */}
      <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-0.5 w-3 bg-primary" />
          실거래가 (20년)
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block size-2.5 rounded-full bg-emerald-600" />
          의원 보유 신고가
        </span>
      </div>

      {isPending ? (
        <div className="mt-3 flex h-44 items-center justify-center rounded-lg bg-muted/50 text-xs text-muted-foreground">
          국토교통부 20년 실거래가 추이를 불러오는 중…
        </div>
      ) : chartData.length === 0 ? (
        <div className="mt-3 flex h-32 items-center justify-center rounded-lg bg-muted/50 text-xs text-muted-foreground">
          차트에 표시할 거래 데이터가 없습니다.
        </div>
      ) : (
        <div className="mt-3 h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 18, right: 14, left: -10, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="ts"
                type="number"
                scale="time"
                domain={[domainMin, domainMax]}
                tickFormatter={formatShortYearMonth}
                tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                tickCount={6}
              />
              <YAxis
                tickFormatter={(v: number) => `${v}억`}
                tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                domain={[yMin, yMax]}
                width={48}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const pt = payload[0]?.payload as ChartPoint | undefined;
                  if (!pt) return null;
                  return (
                    <div className="rounded-lg border bg-popover px-2.5 py-2 text-xs shadow-md">
                      <p className="font-semibold text-foreground">{pt.date}</p>
                      {pt.tradePrice !== undefined && (
                        <p className="mt-0.5 text-primary">
                          실거래: <span className="font-bold">{formatPrice(pt.tradePrice)}</span>
                          {pt.tradeArea ? ` (전용 ${pt.tradeArea}㎡)` : ""}
                        </p>
                      )}
                      {pt.memberPrice !== undefined && (
                        <p className="mt-0.5 font-semibold text-emerald-700">
                          {pt.memberLabel}: {formatPrice(pt.memberPrice)}
                        </p>
                      )}
                    </div>
                  );
                }}
              />
              <Line
                type="monotone"
                dataKey="tradePrice"
                stroke="var(--primary)"
                strokeWidth={1.8}
                dot={{ r: 2, fill: "var(--primary)" }}
                connectNulls
                isAnimationActive={false}
              />
              {memberMarkers.map((m) => (
                <ReferenceDot
                  key={m.id}
                  x={m.ts}
                  y={m.price}
                  r={6}
                  fill="#059669"
                  stroke="#ffffff"
                  strokeWidth={2}
                  label={{
                    value: `${m.memberName} ${formatPrice(m.price)}`,
                    position: "top",
                    fontSize: 10,
                    fontWeight: 700,
                    fill: "#047857",
                  }}
                />
              ))}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {!isPending && filteredTrades.length === 0 && (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          * 실거래 신고 내역이 없어 의원 신고가 기준으로 표시됩니다.
        </p>
      )}
    </section>
  );
}
