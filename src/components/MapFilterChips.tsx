import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Dataset } from "@/data/holdings";
import { latestAssemblyTerm, partyList, type MapFilter } from "@/lib/holdings";

interface MapFilterChipsProps {
  data: Dataset;
  filter: MapFilter;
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

  const isCurrent = filter.kind === "current";
  const isAll = filter.kind === "all";
  const isStatus = filter.kind === "status";
  const isParty = filter.kind === "party";

  const scopeLabel = isAll ? "전체(역대)" : `현직(${currentTerm}대)`;
  const statusLabel = isStatus ? `보유여부: ${filter.status === "보유" ? "보유중" : filter.status === "매도" ? "매도완료" : "퇴직 시 보유"}` : "보유여부";
  const partyLabel = isParty ? `정당: ${filter.party}` : "정당";

  const chipBase =
    "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer";
  const activeStyle = "border-primary bg-primary text-primary-foreground";
  const inactiveStyle = "border-border bg-background text-foreground hover:bg-accent";

  return (
    <nav
      ref={navRef}
      aria-label="지도 필터"
      className="relative z-20 flex shrink-0 items-center gap-1.5 border-b bg-background px-3 py-2"
    >
      {/* 1. 기준 범위 드롭다운: 현직(22대) 기본 / 전체(역대 포함) */}
      <div className="relative">
        <button
          type="button"
          aria-expanded={openMenu === "scope"}
          onClick={() => setOpenMenu((cur) => (cur === "scope" ? null : "scope"))}
          className={`${chipBase} ${isCurrent || isAll ? activeStyle : inactiveStyle}`}
        >
          <span>{scopeLabel}</span>
          <ChevronDown
            className={`size-3.5 transition-transform ${openMenu === "scope" ? "rotate-180" : ""}`}
          />
        </button>

        {openMenu === "scope" && (
          <div
            role="menu"
            className="absolute left-0 top-full mt-1.5 min-w-[152px] overflow-hidden rounded-xl border bg-popover p-1 shadow-lg"
          >
            <Link
              to="/"
              search={{}}
              replace
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onChange();
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                isCurrent ? "bg-primary/10 text-primary" : "text-foreground hover:bg-accent"
              }`}
            >
              <span>현직 ({currentTerm}대 기준)</span>
              {isCurrent && <span className="text-[10px]">●</span>}
            </Link>
            <Link
              to="/"
              search={{ scope: "all" }}
              replace
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onChange();
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                isAll ? "bg-primary/10 text-primary" : "text-foreground hover:bg-accent"
              }`}
            >
              <span>전체 (역대 포함)</span>
              {isAll && <span className="text-[10px]">●</span>}
            </Link>
          </div>
        )}
      </div>

      {/* 2. 보유여부 드롭다운 (보유중 / 매도완료 / 퇴직 시 보유) */}
      <div className="relative">
        <button
          type="button"
          aria-expanded={openMenu === "status"}
          onClick={() => setOpenMenu((cur) => (cur === "status" ? null : "status"))}
          className={`${chipBase} ${isStatus ? activeStyle : inactiveStyle}`}
        >
          <span>{statusLabel}</span>
          <ChevronDown
            className={`size-3.5 transition-transform ${openMenu === "status" ? "rotate-180" : ""}`}
          />
        </button>

        {openMenu === "status" && (
          <div
            role="menu"
            className="absolute left-0 top-full mt-1.5 min-w-[144px] overflow-hidden rounded-xl border bg-popover p-1 shadow-lg"
          >
            <Link
              to="/"
              search={{ show: "held" }}
              replace
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onChange();
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                isStatus && filter.status === "보유"
                  ? "bg-primary/10 text-primary"
                  : "text-foreground hover:bg-accent"
              }`}
            >
              <span>보유중</span>
              {isStatus && filter.status === "보유" && <span className="text-[10px]">●</span>}
            </Link>
            <Link
              to="/"
              search={{ show: "sold" }}
              replace
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onChange();
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                isStatus && filter.status === "매도"
                  ? "bg-primary/10 text-primary"
                  : "text-foreground hover:bg-accent"
              }`}
            >
              <span>매도완료</span>
              {isStatus && filter.status === "매도" && <span className="text-[10px]">●</span>}
            </Link>
            <Link
              to="/"
              search={{ show: "retired" }}
              replace
              role="menuitem"
              onClick={() => {
                setOpenMenu(null);
                onChange();
              }}
              className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                isStatus && filter.status === "퇴직 시 보유"
                  ? "bg-primary/10 text-primary"
                  : "text-foreground hover:bg-accent"
              }`}
            >
              <span>퇴직 시 보유</span>
              {isStatus && filter.status === "퇴직 시 보유" && (
                <span className="text-[10px]">●</span>
              )}
            </Link>
          </div>
        )}
      </div>

      {/* 3. 정당 드롭다운 */}
      <div className="relative">
        <button
          type="button"
          aria-expanded={openMenu === "party"}
          onClick={() => setOpenMenu((cur) => (cur === "party" ? null : "party"))}
          className={`${chipBase} ${isParty ? activeStyle : inactiveStyle}`}
        >
          <span>{partyLabel}</span>
          <ChevronDown
            className={`size-3.5 transition-transform ${openMenu === "party" ? "rotate-180" : ""}`}
          />
        </button>

        {openMenu === "party" && (
          <div
            role="menu"
            className="absolute right-0 top-full mt-1.5 max-h-64 min-w-[152px] overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg"
          >
            {parties.length === 0 ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">등록된 정당이 없습니다</p>
            ) : (
              parties.map((party) => {
                const selected = isParty && filter.party === party;
                return (
                  <Link
                    key={party}
                    to="/"
                    search={{ party }}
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
    </nav>
  );
}
