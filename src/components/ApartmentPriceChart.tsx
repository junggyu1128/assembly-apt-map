import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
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
  memberStatus?: "보유" | "매도";
}

function toTimestamp(dateStr: string): number {
  const t = Date.parse(dateStr);
  return Number.isFinite(t) ? t : 0;
}

function formatShortMonth(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  const yy = String(d.getUTCFullYear()).slice(2);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${yy}.${mm}`;
}

export function ApartmentPriceChart({ apartment, holdings }: ApartmentPriceChartProps) {
  const runFetch = useServerFn(fetchApartmentTradeHistory);
  const [selectedArea, setSelectedArea] = useState<number | "all">("all");

  const { data, isPending } = useQuery({
    queryKey: ["apt-trade-history", apartment.id, apartment.name, apartment.address],
    queryFn: () =>
      runFetch({
        data: {
          apartmentName: apartment.name,
          address: apartment.address,
        },
      }),
    staleTime: 1000 * 60 * 30,
  });

  const allTrades = data?.trades ?? [];

  // 의원이 보유/매도한 전용면적 목록 (필터 칩 제공)
  const memberAreas = useMemo(() => {
    const unique = [...new Set(holdings.map((h) => Math.round(h.area)))].sort((a, b) => a - b);
    return unique;
  }, [holdings]);

  const filteredTrades = useMemo(() => {
    if (selectedArea === "all") return allTrades;
    return allTrades.filter((t) => Math.abs(Math.round(t.area) - selectedArea) <= 8);
  }, [allTrades, selectedArea]);

  const filteredHoldings = useMemo(() => {
    if (selectedArea === "all") return holdings;
    return holdings.filter((h) => Math.abs(Math.round(h.area) - selectedArea) <= 8);
  }, [holdings, selectedArea]);

  // 실거래가 시계열과 의원 신고 내역 포인트를 시간축(ts)으로 병합합니다.
  const { chartData, memberMarkers, domainMin, domainMax } = useMemo(() => {
    const points: ChartPoint[] = [];

    for (const t of filteredTrades) {
      const ts = toTimestamp(t.date);
      if (!ts) continue;
      points.push({
        date: t.date,
        ts,
        label: `${t.date} 실거래 (${formatPyeong(t.area)})`,
        tradePrice: Number((t.price / 10000).toFixed(2)),
        tradeArea: t.area,
      });
    }

    const markers: {
      id: string;
      ts: number;
      date: string;
      price: number;
      memberName: string;
      status: "보유" | "매도";
    }[] = [];

    for (const h of filteredHoldings) {
      const ts = toTimestamp(h.date);
      if (!ts) continue;
      markers.push({
        id: h.id,
        ts,
        date: h.date,
        price: Number(h.price.toFixed(2)),
        memberName: h.member.name,
        status: h.status,
      });
      points.push({
        date: h.date,
        ts,
        label: `${h.date} ${h.member.name} (${h.status})`,
        memberLabel: `${h.member.name} (${h.status})`,
        memberPrice: Number(h.price.toFixed(2)),
        memberStatus: h.status,
      });
    }

    points.sort((a, b) => a.ts - b.ts);

    const allTs = points.map((p) => p.ts);
    const minTs = allTs.length > 0 ? Math.min(...allTs) - 1000 * 60 * 60 * 24 * 20 : 0;
    const maxTs = allTs.length > 0 ? Math.max(...allTs) + 1000 * 60 * 60 * 24 * 20 : 0;

    return {
      chartData: points,
      memberMarkers: markers,
      domainMin: minTs,
      domainMax: maxTs,
    };
  }, [filteredTrades, filteredHoldings]);

  return (
    <section aria-label="실거래가 추이 및 의원 매수·매도 비교" className="mt-4 rounded-xl border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-foreground">실거래가 추이 · 의원 신고가 비교</h3>
          <p className="text-[11px] text-muted-foreground">
            최근 2년 국토부 실거래가(파란선)와 국회의원 매수·매도 신고가
          </p>
        </div>

        {memberAreas.length > 1 && (
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setSelectedArea("all")}
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                selectedArea === "all"
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-secondary-foreground"
              }`}
            >
              전체 평형
            </button>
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
          실거래가
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block size-2.5 rounded-full bg-emerald-600" />
          의원 보유 신고가
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block size-2.5 rounded-full bg-sold" />
          의원 매도가
        </span>
      </div>

      {isPending ? (
        <div className="mt-3 flex h-44 items-center justify-center rounded-lg bg-muted/50 text-xs text-muted-foreground">
          국토교통부 실거래가 추이를 불러오는 중…
        </div>
      ) : chartData.length === 0 ? (
        <div className="mt-3 flex h-32 items-center justify-center rounded-lg bg-muted/50 text-xs text-muted-foreground">
          차트에 표시할 거래 데이터가 없습니다.
        </div>
      ) : (
        <div className="mt-3 h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 14, right: 12, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="ts"
                type="number"
                scale="time"
                domain={[domainMin, domainMax]}
                tickFormatter={formatShortMonth}
                tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                tickCount={5}
              />
              <YAxis
                tickFormatter={(v: number) => `${v}억`}
                tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                domain={["auto", "auto"]}
                width={46}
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
                        <p className="mt-0.5 font-semibold text-foreground">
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
                strokeWidth={2}
                dot={{ r: 2.5, fill: "var(--primary)" }}
                connectNulls
                isAnimationActive={false}
              />
              {memberMarkers.map((m) => (
                <ReferenceDot
                  key={m.id}
                  x={m.ts}
                  y={m.price}
                  r={6}
                  fill={m.status === "보유" ? "#059669" : "var(--sold)"}
                  stroke="#ffffff"
                  strokeWidth={2}
                  label={{
                    value: `${m.memberName} ${formatPrice(m.price)}`,
                    position: "top",
                    fontSize: 10,
                    fontWeight: 700,
                    fill: m.status === "보유" ? "#047857" : "#c2410c",
                  }}
                />
              ))}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {!isPending && filteredTrades.length === 0 && (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          * 최근 2년 내 실거래 신고 내역이 없어 의원 신고가 기준으로 표시됩니다.
        </p>
      )}
    </section>
  );
}
