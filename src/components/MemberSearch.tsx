import { ChevronDown, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  /** 국회의원이 보유한 아파트 클릭 시 지도로 이동 */
  onSelectApartment?: (apartmentId: string) => void;
}

type TermFilter = "all" | "current" | "former";

export function MemberSearch({ data, initialQuery = "", onSelectApartment }: MemberSearchProps) {
  const [query, setQuery] = useState(initialQuery);
  const [termFilter, setTermFilter] = useState<TermFilter>("all");
  const [selectedParty, setSelectedParty] = useState<string>("all");
  const [partyMenuOpen, setPartyMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; maxHeight: number }>({
    top: 140,
    left: 12,
    maxHeight: 280,
  });
  const partyBtnRef = useRef<HTMLButtonElement>(null);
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

  const updateMenuPosition = useCallback(() => {
    if (typeof window === "undefined") return;
    const anchor = partyBtnRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const top = Math.max(8, Math.round(rect.bottom + 6));
    const left = Math.max(8, Math.min(Math.round(rect.left), window.innerWidth - 180));
    const maxHeight = Math.max(180, window.innerHeight - top - 16);
    setMenuPos({ top, left, maxHeight });
  }, []);

  const togglePartyMenu = () => {
    if (partyMenuOpen) {
      setPartyMenuOpen(false);
    } else {
      setPartyMenuOpen(true);
      updateMenuPosition();
    }
  };

  useEffect(() => {
    if (!partyMenuOpen) return;
    updateMenuPosition();
    const onResize = () => updateMenuPosition();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPartyMenuOpen(false);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [partyMenuOpen, updateMenuPosition]);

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

  // 지도 필터(MapFilterChips)와 동일한 단일 캡슐 스타일
  const pillBase =
    "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border text-xs font-semibold transition-colors";
  const pillInactive = `${pillBase} border-border bg-background text-foreground hover:bg-accent`;
  const pillActive = `${pillBase} border-primary bg-primary text-primary-foreground`;
  const chipClass = (active: boolean) => `${active ? pillActive : pillInactive} px-3`;

  const isPartyFiltered = selectedParty !== "all";
  const partyLabel = isPartyFiltered ? `정당: ${selectedParty}` : "정당";

  const partyDropdownPortal =
    partyMenuOpen && typeof document !== "undefined"
      ? createPortal(
          <>
            <div
              aria-hidden
              onClick={() => setPartyMenuOpen(false)}
              className="fixed inset-0 z-[9990] bg-transparent"
            />
            <div
              role="menu"
              style={{
                top: menuPos.top,
                left: menuPos.left,
                maxHeight: menuPos.maxHeight,
              }}
              className="fixed z-[9991] min-w-[164px] overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-2xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setSelectedParty("all");
                  setPartyMenuOpen(false);
                }}
                className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-accent ${
                  !isPartyFiltered ? "bg-primary/10 font-bold text-primary" : "text-foreground"
                }`}
              >
                전체 정당
              </button>
              {parties.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSelectedParty(p);
                    setPartyMenuOpen(false);
                  }}
                  className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-accent ${
                    selectedParty === p ? "bg-primary/10 font-bold text-primary" : "text-foreground"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </>,
          document.body,
        )
      : null;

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

        {/* 대수 필터(전체 / 현직(22대) / 전직) + 지도와 동일한 정당 캡슐 드롭다운 */}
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

          {isPartyFiltered ? (
            <div className={`${pillActive} overflow-hidden`}>
              <button
                ref={partyBtnRef}
                type="button"
                onClick={togglePartyMenu}
                aria-expanded={partyMenuOpen}
                aria-haspopup="menu"
                className="inline-flex h-full items-center pl-3 pr-1.5 text-xs font-semibold text-primary-foreground"
              >
                <span>{partyLabel}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedParty("all");
                }}
                aria-label="정당 필터 해제"
                className="inline-flex h-full items-center pl-1 pr-2.5 text-primary-foreground/90 hover:text-primary-foreground"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : (
            <button
              ref={partyBtnRef}
              type="button"
              onClick={togglePartyMenu}
              aria-expanded={partyMenuOpen}
              aria-haspopup="menu"
              className={`${pillInactive} gap-1 px-3`}
            >
              <span>정당</span>
              <ChevronDown className="size-3.5 opacity-80" />
            </button>
          )}

          {(termFilter !== "all" || isPartyFiltered || query.trim() !== "") && (
            <button
              type="button"
              onClick={() => {
                setTermFilter("all");
                setSelectedParty("all");
                setQuery("");
                setPartyMenuOpen(false);
              }}
              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-secondary px-3 text-xs font-semibold text-secondary-foreground transition-colors hover:bg-accent"
            >
              <X className="size-3.5" />
              <span>초기화</span>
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
                        <li key={h.id}>
                          <button
                            type="button"
                            onClick={() => onSelectApartment?.(h.apartment.id)}
                            disabled={!onSelectApartment}
                            className={`w-full rounded-lg border bg-background p-3 text-left transition-colors ${
                              onSelectApartment ? "cursor-pointer hover:border-primary/50 hover:bg-accent/50" : ""
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-foreground">
                                  {h.apartment.name}
                                  {onSelectApartment && (
                                    <span className="ml-1.5 text-[11px] font-semibold text-primary">
                                      지도 ›
                                    </span>
                                  )}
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
                                {h.date ? `(${h.date} 기준)` : ""}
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
                                  예상 차액 {formatPriceDiff(val.diffEok)}
                                </span>
                              )}
                            </div>
                          </button>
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

      {partyDropdownPortal}
    </div>
  );
}
