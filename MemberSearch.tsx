import { Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Dataset } from "@/data/holdings";
import {
  formatPrice,
  formatPriceDiff,
  formatPyeong,
  formatTerms,
  holdingsForMember,
  holdingValuation,
  isCurrentMember,
  latestAssemblyTerm,
  searchMembers,
  termList,
} from "@/lib/holdings";
import { MemberAvatar } from "@/components/MemberAvatar";
import { ShareButton } from "@/components/ShareButton";
import { StatusBadge } from "@/components/StatusBadge";

interface MemberSearchProps {
  data: Dataset;
  initialQuery?: string;
}

export function MemberSearch({ data, initialQuery = "" }: MemberSearchProps) {
  const [query, setQuery] = useState(initialQuery);
  const [selectedTerm, setSelectedTerm] = useState<number | "all">("all");
  const currentTerm = useMemo(() => latestAssemblyTerm(data), [data]);
  const terms = useMemo(() => termList(data), [data]);

  useEffect(() => {
    if (initialQuery) setQuery(initialQuery);
  }, [initialQuery]);

  const results = useMemo(() => {
    const byName = searchMembers(data, query);
    if (selectedTerm === "all") return byName;
    return byName.filter((m) => m.terms.includes(selectedTerm));
  }, [data, query, selectedTerm]);

  return (
    <div className="h-full overflow-y-auto bg-muted">
      <div className="sticky top-0 z-10 space-y-2 border-b bg-background px-4 py-3">
        <label className="relative block">
          <span className="sr-only">국회의원 이름 검색</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="의원 이름을 입력하세요 (예: 이학영)"
            className="h-11 w-full rounded-xl border border-input bg-muted pl-9 pr-3 text-sm text-foreground outline-hidden placeholder:text-muted-foreground focus:border-primary focus:bg-background focus:ring-3 focus:ring-primary/20"
          />
        </label>

        {terms.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
            <button
              type="button"
              onClick={() => setSelectedTerm("all")}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                selectedTerm === "all"
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-foreground hover:bg-accent"
              }`}
            >
              전체 대수
            </button>
            {terms.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSelectedTerm(t)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  selectedTerm === t
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground hover:bg-accent"
                }`}
              >
                {t}대 {t === currentTerm ? "(현직)" : ""}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-3 p-4">
        <p className="text-xs text-muted-foreground">
          {query.trim() ? `검색 결과 ${results.length}명` : `조회된 의원 ${results.length}명`}
        </p>

        {results.length === 0 && (
          <div className="rounded-xl border bg-card px-4 py-10 text-center">
            <p className="text-sm font-semibold text-foreground">검색 결과가 없습니다</p>
            <p className="mt-1 text-xs text-muted-foreground">의원 이름 또는 대수 필터를 확인해 주세요.</p>
          </div>
        )}

        {results.map((member) => {
          const history = holdingsForMember(data, member.id);
          const isCurrent = isCurrentMember(member, currentTerm);
          return (
            <article key={member.id} className="rounded-xl border bg-card p-4 shadow-sm">
              <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <MemberAvatar
                    name={member.name}
                    party={member.party}
                    photoUrl={member.photoUrl}
                    size="md"
                  />
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                    <h2 className="text-base font-bold text-foreground">{member.name}</h2>
                  <span className="rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-secondary-foreground">
                    {member.party}
                  </span>
                  <span className="text-xs text-muted-foreground">{formatTerms(member.terms)}</span>
                  {!isCurrent && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                      전직
                    </span>
                  )}
                  </div>
                </div>
                <ShareButton
                  title={`${member.name} 의원 보유 아파트 | 정치인따라강남가자`}
                  text={`${member.name} (${member.party}) 국회의원의 아파트 보유 이력`}
                  url={`/?tab=members&member=${encodeURIComponent(member.name)}`}
                  label="링크 공유"
                />
              </header>

              <ol className="mt-4 space-y-4 border-l-2 border-border pl-4">
                {history.map((h) => {
                  const val = holdingValuation(data, h);
                  const dotColor =
                    h.status === "보유" ? "bg-primary" : "bg-amber-500";
                  return (
                    <li key={h.id} className="relative">
                      <span
                        aria-hidden
                        className={`absolute -left-[23px] top-1 size-3 rounded-full border-2 border-card ${dotColor}`}
                      />
                      <p className="text-xs text-muted-foreground">{h.date} 기준</p>
                      <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                        <h3 className="truncate text-sm font-bold text-foreground">
                          {h.apartment.name}
                        </h3>
                        <StatusBadge status={h.status} date={h.date} />
                      </div>
                      <p className="truncate text-xs text-muted-foreground">{h.apartment.address}</p>
                      <p className="mt-1.5 text-sm text-foreground">
                        <span className="font-bold text-primary">{formatPrice(h.price)}</span>
                        <span className="text-muted-foreground"> · </span>
                        {formatPyeong(h.area)} ({h.area}㎡)
                        <span className="text-muted-foreground"> · </span>
                        {h.ownership}
                      </p>
                      {val.isRecentTrade && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {val.isRealized ? `매도신고 ${formatPrice(val.currentEok)} · 신고가 차액 ` : `최근 실거래 ${formatPrice(val.currentEok)} · 신고가 대비 `}
                          <span
                            className={`font-bold ${
                              val.diffEok > 0.05
                                ? "text-rose-600"
                                : val.diffEok < -0.05
                                  ? "text-blue-600"
                                  : "text-foreground"
                            }`}
                          >
                            {formatPriceDiff(val.diffEok)}
                          </span>
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            </article>
          );
        })}
      </div>
    </div>
  );
}
