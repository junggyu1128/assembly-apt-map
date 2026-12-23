import { Search, X } from "lucide-react";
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
} from "@/lib/holdings";
import { MemberAvatar } from "@/components/MemberAvatar";
import { ShareButton } from "@/components/ShareButton";
import { StatusBadge } from "@/components/StatusBadge";

interface MemberSearchProps {
  data: Dataset;
  initialQuery?: string;
}

type TermFilter = "all" | "current" | "former";

export function MemberSearch({ data, initialQuery = "" }: MemberSearchProps) {
  const [query, setQuery] = useState(initialQuery);
  const [termFilter, setTermFilter] = useState<TermFilter>("all");
  const [selectedParty, setSelectedParty] = useState<string>("all");
  const currentTerm = useMemo(() => latestAssemblyTerm(data), [data]);

  // 전체 정당 목록 (데이터 기준 동적 추출)
  const parties = useMemo(() => {
    const set = new Set<string>();
    for (const m of data.members) {
      const p = (m.party ?? "").trim();
      if (p && p !== "미기재" && p !== "미분류") set.add(p);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ko"));
  }, [data.members]);

  useEffect(() => {
    if (initialQuery) setQuery(initialQuery);
  }, [initialQuery]);

  const results = useMemo(() => {
    const byName = searchMembers(data, query);
    return byName.filter((m) => {
      if (termFilter === "current" && !isCurrentMember(m, currentTerm)) return false;
      if (termFilter === "former" && isCurrentMember(m, currentTerm)) return false;
      if (selectedParty !== "all") {
        const p = (m.party ?? "").trim();
        if (p !== selectedParty) return false;
      }
      return true;
    });
  }, [data, query, termFilter, selectedParty, currentTerm]);

  const chipClass = (active: boolean) =>
    `inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors ${
      active
        ? "border-primary bg-primary text-primary-foreground"
        : "border-border bg-background text-foreground hover:bg-accent"
    }`;

  return (
    <div className="h-full overflow-y-auto bg-muted">
      <div className="sticky top-0 z-10 space-y-2 border-b bg-background px-4 py-3">
        <label className="relative block">
          <span className="sr-only">국회의원 이름 검색</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="국회의원 이름 검색"
            className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="검색어 지우기"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </label>

        {/* 대수 필터(전체 / 현직(22대) / 전직) + 정당별 필터 */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTermFilter("all")}
            className={chipClass(termFilter === "all")}
          >
            전체
          </button>
          <button
            type="button"
            onClick={() => setTermFilter("current")}
            className={chipClass(termFilter === "current")}
          >
            현직({currentTerm}대)
          </button>
          <button
            type="button"
            onClick={() => setTermFilter("former")}
            className={chipClass(termFilter === "former")}
          >
            전직
          </button>

          <select
            aria-label="정당별 필터"
            value={selectedParty}
            onChange={(e) => setSelectedParty(e.target.value)}
            className={`h-8 rounded-full border px-3 text-xs font-semibold transition-colors focus:border-primary focus:outline-none ${
              selectedParty !== "all"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-foreground hover:bg-accent"
            }`}
          >
            <option value="all" className="bg-background text-foreground">
              정당 전체
            </option>
            {parties.map((p) => (
              <option key={p} value={p} className="bg-background text-foreground">
                {p}
              </option>
            ))}
          </select>

          {(termFilter !== "all" || selectedParty !== "all" || query.trim() !== "") && (
            <button
              type="button"
              onClick={() => {
                setTermFilter("all");
                setSelectedParty("all");
                setQuery("");
              }}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-secondary px-2.5 text-xs font-semibold text-secondary-foreground hover:bg-accent"
            >
              <X className="size-3" />
              초기화
            </button>
          )}
        </div>

        <p className="text-[11px] text-muted-foreground">
          검색 결과 <span className="font-bold text-foreground">{results.length}</span>명
        </p>
      </div>

      {results.length === 0 ? (
        <div className="px-4 py-12 text-center text-sm text-muted-foreground">
          조건에 맞는 국회의원이 없습니다.
        </div>
      ) : (
        <ul className="space-y-3 p-4">
          {results.map((member) => {
            const list = holdingsForMember(data, member.id);
            const current = isCurrentMember(member, currentTerm);
            return (
              <li key={member.id} className="rounded-xl border bg-card p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <MemberAvatar
                      name={member.name}
                      party={member.party}
                      photoUrl={member.photoUrl}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-base font-bold text-foreground">{member.name}</span>
                        <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-secondary-foreground">
                          {member.party || "무소속/미분류"}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            current
                              ? "bg-primary/10 text-primary"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {current ? `현직(${currentTerm}대)` : "전직"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatTerms(member.terms)}
                      </p>
                    </div>
                  </div>
                  <ShareButton
                    title={`${member.name} 의원 아파트 보유 내역 | 정치인따라강남가자`}
                    text={`${member.name} 의원 (${member.party || "무소속/미분류"}) 보유 아파트 내역`}
                    url={`/?tab=members&member=${encodeURIComponent(member.name)}`}
                    label="공유"
                  />
                </div>

                {list.length === 0 ? (
                  <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                    등록된 아파트 보유 이력이 없습니다.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {list.map((h) => {
                      const val = holdingValuation(data, h);
                      const gainPositive = val.diffEok > 0.05;
                      const gainNegative = val.diffEok < -0.05;
                      return (
                        <li key={h.id} className="rounded-lg border bg-background p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-foreground">
                                {h.apartment.name}
                              </p>
                              <p className="truncate text-xs text-muted-foreground">
                                {h.apartment.address}
                              </p>
                            </div>
                            <StatusBadge status={h.status} date={h.date} />
                          </div>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-muted-foreground">
                              {formatPyeong(h.area)} ({h.area}㎡) · 신고가{" "}
                              <strong className="text-foreground">{formatPrice(h.price)}</strong>
                            </span>
                            {val.isRecentTrade && (
                              <span
                                className={`font-bold ${
                                  gainPositive
                                    ? "text-rose-600"
                                    : gainNegative
                                      ? "text-blue-600"
                                      : "text-foreground"
                                }`}
                              >
                                {formatPriceDiff(val.diffEok)}
                              </span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
