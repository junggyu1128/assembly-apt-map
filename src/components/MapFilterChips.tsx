import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Dataset } from "@/data/holdings";
import { latestAssemblyTerm, type MapFilterState } from "@/lib/holdings";

interface MapFilterChipsProps {
  data: Dataset;
  filter: MapFilterState;
  onChange?: () => void;
}

type OpenMenu = "scope" | "status" | "party" | null;

export function MapFilterChips({ data, filter, onChange }: MapFilterChipsProps) {
  const navigate = useNavigate();
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const currentTerm = useMemo(() => latestAssemblyTerm(data), [data]);

  const parties = useMemo(() => {
    const set = new Set<string>();
    for (const m of data.members) {
      const p = (m.party ?? "").trim();
      if (p && p !== "미기재" && p !== "미분류") set.add(p);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ko"));
  }, [data.members]);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (hostRef.current && !hostRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const currentShow: "held" | "sold" | "retired" | undefined =
    filter.status === "보유"
      ? "held"
      : filter.status === "매도"
        ? "sold"
        : filter.status === "퇴직 시 보유"
          ? "retired"
          : undefined;

  const currentScope: "all" | undefined = filter.scope === "all" ? "all" : undefined;

  const applySearch = (next: {
    scope?: "all" | undefined;
    show?: "held" | "sold" | "retired" | undefined;
    party?: string | undefined;
  }) => {
    setOpenMenu(null);
    onChange?.();
    const search: Record<string, string> = {};
    if (next.scope === "all") search["scope"] = "all";
    if (next.show) search["show"] = next.show;
    if (next.party) search["party"] = next.party;
    void navigate({ to: "/", search, replace: true });
  };

  const statusLabel =
    filter.status === "보유"
      ? "보유여부: 보유"
      : filter.status === "매도"
        ? "보유여부: 매도완료"
        : filter.status === "퇴직 시 보유"
          ? "보유여부: 퇴직 시 보유"
          : "보유여부";

  const scopeLabel = filter.scope === "all" ? "역대 전체" : `현직(${currentTerm}대)`;
  const partyLabel = filter.party ? `정당: ${filter.party}` : "정당";

  const hasAnyFilter = Boolean(currentScope || currentShow || filter.party);

  // 공통 단일 캡슐 스타일 (배경·모서리를 바깥 컨테이너 1곳에만 지정해 X와 분리되는 현상 원천 차단)
  const pillBase =
    "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border text-xs font-semibold transition-colors";
  const pillInactive = `${pillBase} border-border bg-background text-foreground hover:bg-accent`;
  const pillActive = `${pillBase} border-primary bg-primary text-primary-foreground`;

  return (
    <div
      ref={hostRef}
      className="relative flex items-center gap-1.5 overflow-x-auto border-b bg-background px-3 py-2"
    >
      {/* 1) 기준 범위 (현직 / 역대 전체) */}
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => setOpenMenu(openMenu === "scope" ? null : "scope")}
          aria-expanded={openMenu === "scope"}
          className={`${currentScope ? pillActive : pillInactive} gap-1 px-3`}
        >
          <span>{scopeLabel}</span>
          <ChevronDown className="size-3.5 opacity-80" />
        </button>

        {openMenu === "scope" && (
          <div className="absolute left-0 top-9 z-50 min-w-[140px] rounded-xl border border-border bg-card p-1 shadow-lg">
            <button
              type="button"
              onClick={() => applySearch({ scope: undefined, show: currentShow, party: filter.party })}
              className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-accent ${
                !currentScope ? "bg-primary/10 font-bold text-primary" : "text-foreground"
              }`}
            >
              현직({currentTerm}대)
            </button>
            <button
              type="button"
              onClick={() => applySearch({ scope: "all", show: currentShow, party: filter.party })}
              className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-accent ${
                currentScope === "all" ? "bg-primary/10 font-bold text-primary" : "text-foreground"
              }`}
            >
              역대 전체
            </button>
          </div>
        )}
      </div>

      {/* 2) 보유여부 (하나의 단일 파란색 캡슐: 텍스트 클릭=드롭다운, X 클릭=해제) */}
      <div className="relative shrink-0">
        {currentShow ? (
          <div className={`${pillActive} overflow-hidden`}>
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === "status" ? null : "status")}
              aria-expanded={openMenu === "status"}
              className="inline-flex h-full items-center pl-3 pr-1.5 text-xs font-semibold text-primary-foreground"
            >
              <span>{statusLabel}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                applySearch({ scope: currentScope, show: undefined, party: filter.party });
              }}
              aria-label="보유여부 필터 해제"
              className="inline-flex h-full items-center pl-1 pr-2.5 text-primary-foreground/90 hover:text-primary-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === "status" ? null : "status")}
            aria-expanded={openMenu === "status"}
            className={`${pillInactive} gap-1 px-3`}
          >
            <span>보유여부</span>
            <ChevronDown className="size-3.5 opacity-80" />
          </button>
        )}

        {openMenu === "status" && (
          <div className="absolute left-0 top-9 z-50 min-w-[150px] rounded-xl border border-border bg-card p-1 shadow-lg">
            {[
              { label: "전체", value: undefined },
              { label: "보유", value: "held" as const },
              { label: "매도완료", value: "sold" as const },
              { label: "퇴직 시 보유", value: "retired" as const },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => applySearch({ scope: currentScope, show: opt.value, party: filter.party })}
                className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-accent ${
                  currentShow === opt.value ? "bg-primary/10 font-bold text-primary" : "text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 3) 정당 (하나의 단일 캡슐) */}
      <div className="relative shrink-0">
        {filter.party ? (
          <div className={`${pillActive} overflow-hidden`}>
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === "party" ? null : "party")}
              aria-expanded={openMenu === "party"}
              className="inline-flex h-full items-center pl-3 pr-1.5 text-xs font-semibold text-primary-foreground"
            >
              <span>{partyLabel}</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                applySearch({ scope: currentScope, show: currentShow, party: undefined });
              }}
              aria-label="정당 필터 해제"
              className="inline-flex h-full items-center pl-1 pr-2.5 text-primary-foreground/90 hover:text-primary-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpenMenu(openMenu === "party" ? null : "party")}
            aria-expanded={openMenu === "party"}
            className={`${pillInactive} gap-1 px-3`}
          >
            <span>정당</span>
            <ChevronDown className="size-3.5 opacity-80" />
          </button>
        )}

        {openMenu === "party" && (
          <div className="absolute left-0 top-9 z-50 max-h-60 min-w-[160px] overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-lg">
            <button
              type="button"
              onClick={() => applySearch({ scope: currentScope, show: currentShow, party: undefined })}
              className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-accent ${
                !filter.party ? "bg-primary/10 font-bold text-primary" : "text-foreground"
              }`}
            >
              전체 정당
            </button>
            {parties.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => applySearch({ scope: currentScope, show: currentShow, party: p })}
                className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-accent ${
                  filter.party === p ? "bg-primary/10 font-bold text-primary" : "text-foreground"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 4) 초기화 */}
      {hasAnyFilter && (
        <button
          type="button"
          onClick={() => applySearch({ scope: undefined, show: undefined, party: undefined })}
          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-secondary px-3 text-xs font-semibold text-secondary-foreground transition-colors hover:bg-accent"
        >
          <X className="size-3.5" />
          <span>초기화</span>
        </button>
      )}
    </div>
  );
}
