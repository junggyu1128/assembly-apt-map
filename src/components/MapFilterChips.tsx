import { Link } from "@tanstack/react-router";
import { ChevronDown, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Dataset } from "@/data/holdings";
import { latestAssemblyTerm, partyList, type MapFilterState } from "@/lib/holdings";

interface MapFilterChipsProps {
  data: Dataset;
  filter: MapFilterState;
  onChange: () => void;
}

export function MapFilterChips({ data, filter, onChange }: MapFilterChipsProps) {
  const [openMenu, setOpenMenu] = useState<"scope" | "status" | "party" | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const parties = partyList(data);
  const currentTerm = latestAssemblyTerm(data);

  useEffect(() => {
    if (!openMenu) return;
    const onOutside = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [openMenu]);

  const buildSearch = (next: Partial<MapFilterState>) => {
    const merged: MapFilterState = { ...filter, ...next };
    return {
      ...(merged.scope === "all" ? { scope: "all" as const } : {}),
      ...(merged.status === "보유"
        ? { show: "held" as const }
        : merged.status === "퇴직 시 보유"
          ? { show: "retired" as const }
          : {}),
      ...(merged.party ? { party: merged.party } : {}),
    };
  };

  const hasAnySubFilter = filter.scope === "all" || Boolean(filter.status) || Boolean(filter.party);

  const scopeLabel = filter.scope === "all" ? "전체(역대)" : `현직(${currentTerm}대)`;
  const statusLabel = filter.status ? `보유여부: ${filter.status}` : "보유여부";
  const partyLabel = filter.party ? `정당: ${filter.party}` : "정당";

  const chipBase =
    "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer";
  const activeStyle = "border-primary bg-primary text-primary-foreground";
  const inactiveStyle = "border-border bg-background text-foreground hover:bg-accent";

  return (
    <nav
      ref={navRef}
      aria-label="지도 필터"
      className="relative z-20 flex shrink-0 items-center gap-1.5 overflow-x-auto border-b bg-background px-3 py-2 [scrollbar-width:none]"
    >
      {/* 1. 기준 범위 드롭다운: 현직(22대) / 전체(역대 포함) */}
      <div className="relative">
        <button
          type="button"
          aria-expanded={openMenu === "scope"}
          onClick={() => setOpenMenu((cur) => (cur === "scope" ? null : "scope"))}
          className={`${chipBase} ${filter.scope === "all" ? activeStyle : inactiveStyle}`}
        >
          <span>{scopeLabel}</span>
          <ChevronDown
            className={`size-3.5 transition-transform ${openMenu === "scope" ? "rotate-180" : ""}`}
          />
        </button>

        {openMenu === "scope" && (
          <div
            role="menu"
            className="absolute left-0 top-full mt-1.5 min-w-[164px] overflow-hidden rounded-xl border bg-popover p-1 shadow-lg"
          >
            <Link
              to="/"
              search={buildSearch({ scope: "current" })}
              replace
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onChange();
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                filter.scope === "current"
                  ? "bg-primary/10 text-primary"
                  : "text-foreground hover:bg-accent"
              }`}
            >
              <span>현직 ({currentTerm}대 기본)</span>
              {filter.scope === "current" && <span className="text-[10px]">●</span>}
            </Link>
            <Link
              to="/"
              search={buildSearch({ scope: "all" })}
              replace
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onChange();
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                filter.scope === "all"
                  ? "bg-primary/10 text-primary"
                  : "text-foreground hover:bg-accent"
              }`}
            >
              <span>전체 (역대 포함)</span>
              {filter.scope === "all" && <span className="text-[10px]">●</span>}
            </Link>
          </div>
        )}
      </div>

      {/* 2. 보유여부 드롭다운 (필터 해제 + 보유중 + 퇴직 시 보유) */}
      <div className="relative">
        <div className="inline-flex items-center">
          <button
            type="button"
            aria-expanded={openMenu === "status"}
            onClick={() => setOpenMenu((cur) => (cur === "status" ? null : "status"))}
            className={`${chipBase} ${filter.status ? activeStyle : inactiveStyle}`}
          >
            <span>{statusLabel}</span>
            {filter.status ? (
              <Link
                to="/"
                search={buildSearch({ status: undefined })}
                replace
                aria-label="보유여부 필터 해제"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenu(null);
                  onChange();
                }}
                className="ml-0.5 rounded-full p-0.5 hover:bg-primary-foreground/20"
              >
                <X className="size-3" />
              </Link>
            ) : (
              <ChevronDown
                className={`size-3.5 transition-transform ${openMenu === "status" ? "rotate-180" : ""}`}
              />
            )}
          </button>
        </div>

        {openMenu === "status" && (
          <div
            role="menu"
            className="absolute left-0 top-full mt-1.5 min-w-[152px] overflow-hidden rounded-xl border bg-popover p-1 shadow-lg"
          >
            <Link
              to="/"
              search={buildSearch({ status: undefined })}
              replace
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onChange();
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                !filter.status
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <span>선택 해제 (전체)</span>
              {!filter.status && <span className="text-[10px]">●</span>}
            </Link>
            <div className="my-1 h-px bg-border" />
            <Link
              to="/"
              search={buildSearch({ status: "보유" })}
              replace
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onChange();
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                filter.status === "보유"
                  ? "bg-primary/10 text-primary"
                  : "text-foreground hover:bg-accent"
              }`}
            >
              <span>보유중</span>
              {filter.status === "보유" && <span className="text-[10px]">●</span>}
            </Link>
            <Link
              to="/"
              search={buildSearch({ status: "퇴직 시 보유" })}
              replace
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onChange();
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                filter.status === "퇴직 시 보유"
                  ? "bg-primary/10 text-primary"
                  : "text-foreground hover:bg-accent"
              }`}
            >
              <span>퇴직 시 보유</span>
              {filter.status === "퇴직 시 보유" && <span className="text-[10px]">●</span>}
            </Link>
          </div>
        )}
      </div>

      {/* 3. 정당 드롭다운 (필터 해제 + 실제 정당 리스트) */}
      <div className="relative">
        <button
          type="button"
          aria-expanded={openMenu === "party"}
          onClick={() => setOpenMenu((cur) => (cur === "party" ? null : "party"))}
          className={`${chipBase} ${filter.party ? activeStyle : inactiveStyle}`}
        >
          <span>{partyLabel}</span>
          {filter.party ? (
            <Link
              to="/"
              search={buildSearch({ party: undefined })}
              replace
              aria-label="정당 필터 해제"
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenu(null);
                onChange();
              }}
              className="ml-0.5 rounded-full p-0.5 hover:bg-primary-foreground/20"
            >
              <X className="size-3" />
            </Link>
          ) : (
            <ChevronDown
              className={`size-3.5 transition-transform ${openMenu === "party" ? "rotate-180" : ""}`}
            />
          )}
        </button>

        {openMenu === "party" && (
          <div
            role="menu"
            className="absolute right-0 top-full mt-1.5 max-h-64 min-w-[160px] overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg"
          >
            <Link
              to="/"
              search={buildSearch({ party: undefined })}
              replace
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onChange();
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                !filter.party
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <span>선택 해제 (전체)</span>
              {!filter.party && <span className="text-[10px]">●</span>}
            </Link>
            <div className="my-1 h-px bg-border" />
            {parties.length === 0 ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">등록된 정당이 없습니다</p>
            ) : (
              parties.map((party) => {
                const selected = filter.party === party;
                return (
                  <Link
                    key={party}
                    to="/"
                    search={buildSearch({ party })}
                    replace
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      onChange();
                    }}
                    className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                      selected
                        ? "bg-primary/10 text-primary"
                        : "text-foreground hover:bg-accent"
                    }`}
                  >
                    <span>{party}</span>
                    {selected && <span className="text-[10px]">●</span>}
                  </Link>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* 4. 전체 필터 초기화 버튼 (하나라도 필터가 적용되어 있을 때 표시) */}
      {hasAnySubFilter && (
        <Link
          to="/"
          search={{}}
          replace
          onClick={() => {
            setOpenMenu(null);
            onChange();
          }}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-muted px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <X className="size-3" />
          초기화
        </Link>
      )}
    </nav>
  );
}
