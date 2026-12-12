import { X } from "lucide-react";
import type { Dataset } from "@/data/holdings";
import {
  formatManwon,
  formatPrice,
  formatPriceDiff,
  formatPyeong,
  formatTerms,
  holdingsForApartment,
  holdingValuation,
  recentTradesForApartment,
} from "@/lib/holdings";
import { ApartmentPriceChart } from "@/components/ApartmentPriceChart";
import { ShareButton } from "@/components/ShareButton";
import { StatusBadge } from "@/components/StatusBadge";

interface ApartmentSheetProps {
  data: Dataset;
  apartmentId: string | null;
  onClose: () => void;
}

export function ApartmentSheet({ data, apartmentId, onClose }: ApartmentSheetProps) {
  const apartment = data.apartments.find((a) => a.id === apartmentId);
  const list = apartment ? holdingsForApartment(data, apartment.id) : [];
  const recent = apartment ? recentTradesForApartment(data, apartment.id) : [];
  const open = apartment !== undefined;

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
            <div className="flex shrink-0 items-center gap-1.5">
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
          </div>

          <section aria-label="최근 실거래가" className="mt-4 rounded-xl bg-primary/10 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="text-sm font-bold text-foreground">최근 실거래가</h3>
              <span className="text-[11px] text-muted-foreground">국토교통부 실거래가 · 최근 3개월</span>
            </div>
            {recent.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">최근 3개월 안에 확인된 거래가 없습니다.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {recent.map((t) => (
                  <li
                    key={t.area}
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

          {/* 전체기간 실거래가 추이 및 국회의원 매수/매도 금액 비교 차트 */}
          <ApartmentPriceChart apartment={apartment} holdings={list} />

          <h3 className="mt-5 text-sm font-bold text-foreground">국회의원 신고 내역 · 시세차익</h3>
          <ul className="mt-2 space-y-3">
            {list.map((h) => {
              const val = holdingValuation(data, h);
              const gainPositive = val.diffEok > 0.05;
              const gainNegative = val.diffEok < -0.05;
              return (
                <li key={h.id} className="rounded-xl border bg-background p-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-base font-bold text-foreground">{h.member.name}</span>
                      <span className="rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-secondary-foreground">
                        {h.member.party}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatTerms(h.member.terms)}
                      </span>
                    </div>
                    <StatusBadge status={h.status} />
                  </div>

                  {/* 현재 기준 추정 시세차익 배너 */}
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-muted/70 px-3 py-2 text-xs">
                    <span className="text-muted-foreground">
                      {h.status === "보유" ? "현재 시세 대비 추정 차익" : "매도가 대비 현재 시세 차이"}
                    </span>
                    {val.isRecentTrade ? (
                      <span
                        className={`font-extrabold ${
                          gainPositive
                            ? "text-rose-600"
                            : gainNegative
                              ? "text-blue-600"
                              : "text-foreground"
                        }`}
                      >
                        {formatPriceDiff(val.diffEok)} (현 시세 {formatPrice(val.currentEok)})
                      </span>
                    ) : (
                      <span className="font-medium text-muted-foreground">
                        최근 실거래가 없음 (신고가 {formatPrice(h.price)})
                      </span>
                    )}
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                    <Field label={`신고가액 (${h.status})`} value={formatPrice(h.price)} strong />
                    <Field
                      label="평형 · 전용면적"
                      value={`${formatPyeong(h.area)} (${h.area}㎡)`}
                    />
                    <Field label="소유형태" value={h.ownership} />
                    <Field label="기준일" value={h.date} />
                  </dl>
                </li>
              );
            })}
          </ul>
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
