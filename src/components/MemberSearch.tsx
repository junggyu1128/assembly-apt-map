import { Search } from "lucide-react";
import { useState } from "react";
import type { Dataset } from "@/data/holdings";
import { formatPrice, formatTerms, holdingsForMember, searchMembers } from "@/lib/holdings";
import { StatusBadge } from "@/components/StatusBadge";

export function MemberSearch({ data }: { data: Dataset }) {
  const [query, setQuery] = useState("");
  const results = searchMembers(data, query);

  return (
    <div className="h-full overflow-y-auto bg-muted">
      <div className="sticky top-0 z-10 border-b bg-background px-4 py-3">
        <label className="relative block">
          <span className="sr-only">국회의원 이름 검색</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="의원 이름을 입력하세요 (예: 김국회)"
            className="h-11 w-full rounded-xl border border-input bg-muted pl-9 pr-3 text-sm text-foreground outline-hidden placeholder:text-muted-foreground focus:border-primary focus:bg-background focus:ring-3 focus:ring-primary/20"
          />
        </label>
      </div>

      <div className="space-y-3 p-4">
        <p className="text-xs text-muted-foreground">
          {query.trim() ? `검색 결과 ${results.length}명` : `전체 의원 ${results.length}명`}
        </p>

        {results.length === 0 && (
          <div className="rounded-xl border bg-card px-4 py-10 text-center">
            <p className="text-sm font-semibold text-foreground">검색 결과가 없습니다</p>
            <p className="mt-1 text-xs text-muted-foreground">의원 이름을 다시 확인해 주세요.</p>
          </div>
        )}

        {results.map((member) => {
          const history = holdingsForMember(data, member.id);
          return (
            <article key={member.id} className="rounded-xl border bg-card p-4 shadow-sm">
              <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="text-base font-bold text-foreground">{member.name}</h2>
                <span className="rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-secondary-foreground">
                  {member.party}
                </span>
                <span className="text-xs text-muted-foreground">{formatTerms(member.terms)}</span>
              </header>

              <ol className="mt-4 space-y-4 border-l-2 border-border pl-4">
                {history.map((h) => (
                  <li key={h.id} className="relative">
                    <span
                      aria-hidden
                      className={`absolute -left-[23px] top-1 size-3 rounded-full border-2 border-card ${
                        h.status === "보유" ? "bg-primary" : "bg-sold"
                      }`}
                    />
                    <p className="text-xs text-muted-foreground">{h.date} 기준</p>
                    <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                      <h3 className="truncate text-sm font-bold text-foreground">
                        {h.apartment.name}
                      </h3>
                      <StatusBadge status={h.status} />
                    </div>
                    <p className="truncate text-xs text-muted-foreground">{h.apartment.address}</p>
                    <p className="mt-1.5 text-sm text-foreground">
                      <span className="font-bold text-primary">{formatPrice(h.price)}</span>
                      <span className="text-muted-foreground"> · </span>
                      전용 {h.area}㎡
                      <span className="text-muted-foreground"> · </span>
                      {h.ownership}
                    </p>
                  </li>
                ))}
              </ol>
            </article>
          );
        })}
      </div>
    </div>
  );
}
