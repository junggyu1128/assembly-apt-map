import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, X } from "lucide-react";
import { useMemo } from "react";
import type { Dataset } from "@/data/holdings";
import {
  formatManwon,
  formatPrice,
  formatPriceDiff,
  formatPyeong,
  formatTerms,
  holdingsForApartment,
  holdingValuation,
  isCurrentMember,
  latestAssemblyTerm,
  recentTradesForApartment,
  type HoldingDetail,
  type RecentTrade,
} from "@/lib/holdings";
import { pickRecentTrade } from "@/lib/real-price";
import { chartCacheQuery } from "@/lib/holdings-data";
import { fetchApartmentTradeHistory } from "@/lib/trade-history.functions";
import { ApartmentPriceChart } from "@/components/ApartmentPriceChart";
import { MemberAvatar } from "@/components/MemberAvatar";
import { ShareButton } from "@/components/ShareButton";
import { getHogangnonoUrl, hasDirectHogangnonoLink } from "@/lib/hogangnono";
import { StatusBadge } from "@/components/StatusBadge";

interface ApartmentSheetProps {
  data: Dataset;
  apartmentId: string | null;
  onClose: () => void;
  /** 국회의원 보유 내역에서 의원 클릭 시 국회의원별 조회 탭으로 연동 */
  onSelectMember?: (memberId: string, memberName: string) => void;
}

export function ApartmentSheet({ data, apartmentId, onClose, onSelectMember }: ApartmentSheetProps) {
  const apartment = data.apartments.find((a) => a.id === apartmentId);
  const list = apartment ? holdingsForApartment(data, apartment.id) : [];
  const dbRecent = apartment ? recentTradesForApartment(data, apartment.id) : [];
  const currentTerm = latestAssemblyTerm(data);
  const open = apartment !== undefined;

  const { data: chartCacheMap, isSuccess: isCacheReady } = useQuery(chartCacheQuery);
  const preloadedTrades = useMemo(() => {
    if (!apartment || !chartCacheMap) return undefined;
    const ids = apartment.mergedIds?.length ? apartment.mergedIds : [apartment.id];
    const combined = ids.flatMap((id) => chartCacheMap.get(id) ?? []);
    if (combined.length === 0) return undefined;
    return combined.sort((a, b) => a.date.localeCompare(b.date));
  }, [chartCacheMap, apartment]);
  const hasPreloaded = Boolean(preloadedTrades && preloadedTrades.length > 0);

  const runFetch = useServerFn(fetchApartmentTradeHistory);
  const { data: historyData } = useQuery({
    queryKey: ["apt-trade-history-20y", apartment?.id ?? "", apartment?.name ?? "", apartment?.address ?? ""],
    queryFn: () =>
      runFetch({
        data: {
          apartmentId: apartment!.id,
          apartmentName: apartment!.name,
          address: apartment!.address,
        },
      }),
    enabled: Boolean(apartment) && isCacheReady && !hasPreloaded,
    staleTime: 1000 * 60 * 60 * 6,
  });

  const liveTrades = hasPreloaded ? preloadedTrades! : (historyData?.trades ?? []);

  // 평형별로 각기 다른 최신 실거래가를 정확히 계산합니다 (모든 평수가 같은 가격으로 나오는 현상 방지)
  const recentByPyeong = useMemo<RecentTrade[]>(() => {
    if (!apartment) return [];
    const distinctHeldAreas = new Map<string, number>();
    for (const h of list) {
      if (!Number.isFinite(h.area) || h.area <= 0) continue;
      const pyKey = formatPyeong(h.area);
      if (!distinctHeldAreas.has(pyKey)) distinctHeldAreas.set(pyKey, h.area);
    }

    if (liveTrades.length > 0) {
      const results: RecentTrade[] = [];
      for (const [, sqm] of distinctHeldAreas) {
        const matched = pickRecentTrade(liveTrades, apartment.name, sqm, apartment.address);
        if (matched) {
          results.push({
            area: matched.area,
            price: matched.price,
            date: matched.date,
          });
        }
      }
      if (results.length > 0) {
        return results.sort((a, b) => a.area - b.area);
      }
    }

    return dbRecent;
  }, [apartment, list, liveTrades, dbRecent]);

  const currentHoldings = list.filter((h) => isCurrentMember(h.member, currentTerm));
  const formerHoldings = list.filter((h) => !isCurrentMember(h.member, currentTerm));

  const renderHoldingCard = (h: HoldingDetail) => {
    // 해당 의원의 평형과 일치하는 최신 실거래가를 우선 사용해 시세차익 계산
    const matchedLive =
      apartment && liveTrades.length > 0
        ? pickRecentTrade(liveTrades, apartment.name, h.area, apartment.address)
        : null;

    const baseVal = holdingValuation(data, h);
    const val =
      h.status === "매도"
        ? baseVal
        : matchedLive
          ? {
              ...baseVal,
              currentEok: matchedLive.price / 10000,
              diffEok: Number((matchedLive.price / 10000 - baseVal.purchaseEok).toFixed(2)),
              isRecentTrade: true,
              dealDate: matchedLive.date,
            }
          : baseVal;

    const gainPositive = val.diffEok > 0.05;
    const gainNegative = val.diffEok < -0.05;
    const isRetiredHeld = h.status === "퇴직 시 보유";

    return (
      <li key={h.id} className="rounded-xl border bg-background p-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <MemberAvatar
              name={h.member.name}
              party={h.member.party}
              photoUrl={h.member.photoUrl}
              size="sm"
            />
            <button
              type="button"
              onClick={() => onSelectMember?.(h.member.id, h.member.name)}
              disabled={!onSelectMember}
              className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-left ${
                onSelectMember ? "group cursor-pointer rounded-md px-1 py-0.5 -mx-1 transition-colors hover:bg-accent" : ""
              }`}
              title={onSelectMember ? `${h.member.name} 의원 상세 조회로 이동` : undefined}
            >
              <span className="text-base font-bold text-foreground group-hover:text-primary group-hover:underline">
                {h.member.name}
              </span>
              <span className="rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-secondary-foreground">
                {h.member.party}
              </span>
              <span className="text-xs text-muted-foreground">{formatTerms(h.member.terms)}</span>
              {onSelectMember && (
                <span className="text-[11px] font-semibold text-primary">상세 ›</span>
              )}
            </button>
          </div>
          <StatusBadge status={h.status} date={h.date} />
        </div>

        {/* 현재 기준 추정 시세차익 배너 (모바일에서도 1줄 유지) */}
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-muted/70 px-2.5 py-2 text-[10px] leading-none sm:text-[11px]">
          <span className="min-w-0 truncate whitespace-nowrap text-muted-foreground">
            {h.status === "매도" ? "신고가액 대비 매도가 차이 (단순 비교·참고용)" : "신고가액 대비 최근 실거래가 차이 (단순 비교·참고용)"}
          </span>
          {val.isRecentTrade ? (
            <span
              className={`shrink-0 whitespace-nowrap font-extrabold tracking-tight ${
                gainPositive
                  ? "text-rose-600"
                  : gainNegative
                    ? "text-blue-600"
                    : "text-foreground"
              }`}
            >
              {val.isRealized ? `${formatPriceDiff(val.diffEok)} (매도신고 ${formatPrice(val.currentEok)})` : `${formatPriceDiff(val.diffEok)} (최근실거래 ${formatPrice(val.currentEok)})` }
            </span>
          ) : (
            <span className="shrink-0 whitespace-nowrap font-medium text-muted-foreground">
              실거래가 매칭 없음 (신고가 {formatPrice(h.price)})
            </span>
          )}
        </div>
        <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
          * 신고가액은 공시가격 기준일 수 있어 실제 매입가 및 실현 차익과 다릅니다.
        </p>

        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <Field
            label={isRetiredHeld ? "신고가액 (퇴직 시점)" : "신고가액 (보유)"}
            value={formatPrice(h.price)}
            strong
          />
          <Field label="평형 · 전용면적" value={`${formatPyeong(h.area)} (${h.area}㎡)`} />
          <Field label="소유형태" value={h.ownership} />
          <Field label="기준일" value={h.date} />
        </dl>

        {isRetiredHeld && (
          <p className="mt-2.5 text-[11px] leading-relaxed text-muted-foreground">
            * 의원 임기 종료({h.date.slice(0, 7)}) 시점 마지막 재산공개 기준이며, 퇴직 이후 매매 여부는
            반영되지 않습니다.
          </p>
        )}
      </li>
    );
  };

  return (
    <section
      aria-label="아파트 상세 정보"
      aria-hidden={!open}
      inert={!open}
      className={`absolute inset-x-0 bottom-0 z-20 max-h-[82%] overflow-y-auto rounded-t-2xl border-t bg-card shadow-sheet transition-transform duration-300 ease-out ${
        open ? "translate-y-0" : "translate-y-full"
      }`}
    >
      <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-border" aria-hidden />
      {apartment && (
        <div className="px-5 pb-6 pt-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold text-foreground">{apartment.name}</h2>
              <p className="truncate text-xs text-muted-foreground">{apartment.address}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <div className="flex items-center gap-1.5">
                <ShareButton
                  title={`${apartment.name} | 정치인따라강남가자`}
                  text={`${apartment.name} (${apartment.address}) 국회의원 보유·실거래가 정보`}
                  url={`/?apt=${encodeURIComponent(apartment.id)}`}
                  label="공유"
                />
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="닫기"
                  className="shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <X className="size-5" />
                </button>
              </div>
              <a
                href={getHogangnonoUrl(apartment.name, apartment.address)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
              >
                <span>호갱노노 바로가기</span>
                <ExternalLink className="size-3.5 shrink-0" />
                {!hasDirectHogangnonoLink(apartment.name, apartment.address) && (
                  <span className="text-[10px] font-normal text-primary/80">(검색)</span>
                )}
              </a>
            </div>
          </div>

          <section aria-label="최근 실거래가" className="mt-4 rounded-xl bg-primary/10 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="text-sm font-bold text-foreground">평형별 최근 실거래가</h3>
              <span className="text-[11px] text-muted-foreground">국토교통부 실거래가 기준</span>
            </div>
            {recentByPyeong.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">확인된 실거래 내역이 없습니다.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {recentByPyeong.map((t) => (
                  <li
                    key={`${formatPyeong(t.area)}-${t.area}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3"
                  >
                    <span className="min-w-0 text-xs text-muted-foreground">
                      {formatPyeong(t.area)} (전용 {t.area}㎡) · {t.date} 거래
                    </span>
                    <span className="shrink-0 text-lg font-extrabold text-primary">
                      {formatManwon(t.price)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 최근 20년 실거래가 추이 및 국회의원 보유 신고가 비교 차트 */}
          <ApartmentPriceChart apartment={apartment} holdings={list} />

          {/* 현직(22대) 국회의원 신고 내역 */}
          {currentHoldings.length > 0 && (
            <>
              <h3 className="mt-5 text-sm font-bold text-foreground">
                현직({currentTerm}대) 국회의원 보유 내역
              </h3>
              <ul className="mt-2 space-y-3">{currentHoldings.map(renderHoldingCard)}</ul>
            </>
          )}

          {/* 과거 이 아파트를 보유했던 전직 의원 내역 */}
          {formerHoldings.length > 0 && (
            <>
              <h3 className="mt-5 text-sm font-bold text-foreground">
                과거 보유했던 전직 의원 이력
              </h3>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                임기 종료 시점 마지막 재산공개 기준이며 퇴직 후 변동은 반영되지 않습니다.
              </p>
              <ul className="mt-2 space-y-3">{formerHoldings.map(renderHoldingCard)}</ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function Field({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={
          strong ? "text-base font-bold text-foreground" : "break-keep font-medium text-foreground"
        }
      >
        {value}
      </dd>
    </div>
  );
}
