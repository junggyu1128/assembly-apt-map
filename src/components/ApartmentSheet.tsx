import { X } from "lucide-react";
import type { Dataset } from "@/data/holdings";
import {
  formatManwon,
  formatPrice,
  formatTerms,
  holdingsForApartment,
  recentTradesForApartment,
} from "@/lib/holdings";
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
      className={`absolute inset-x-0 bottom-0 z-20 max-h-[75%] overflow-y-auto rounded-t-2xl border-t bg-card shadow-sheet transition-transform duration-300 ease-out ${
        open ? "translate-y-0" : "translate-y-full"
      }`}
    >
      <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-border" aria-hidden />
      {apartment && (
        <div className="px-5 pb-5 pt-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold text-foreground">{apartment.name}</h2>
              <p className="truncate text-xs text-muted-foreground">{apartment.address}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="닫기"
              className="shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="size-5" />
            </button>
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
                      전용 {t.area}㎡ 기준 · {t.date} 거래
                    </span>
                    <span className="shrink-0 text-lg font-extrabold text-primary">
                      {formatManwon(t.price)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <h3 className="mt-5 text-sm font-bold text-foreground">국회의원 신고 내역</h3>
          <ul className="mt-2 space-y-3">
            {list.map((h) => (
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

                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <Field label={`신고가액 (${h.status})`} value={formatPrice(h.price)} strong />
                  <Field label="전용면적" value={`${h.area}㎡`} />
                  <Field label="소유형태" value={h.ownership} />
                  <Field label="기준일" value={h.date} />
                </dl>
              </li>
            ))}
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
