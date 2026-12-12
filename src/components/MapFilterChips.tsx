import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Dataset } from "@/data/holdings";
import { partyList, type MapFilter } from "@/lib/holdings";

interface MapFilterChipsProps {
  data: Dataset;
  filter: MapFilter;
  /** 필터를 바꿀 때 (열려 있던 상세 카드를 닫는 데 씁니다) */
  onChange: () => void;
}

export function MapFilterChips({ data, filter, onChange }: MapFilterChipsProps) {
  const [openMenu, setOpenMenu] = useState<"status" | "party" | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const parties = partyList(data);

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

  const isAll = filter.kind === "all";
  const isStatus = filter.kind === "status";
  const isParty = filter.kind === "party";

  const statusLabel = isStatus
    ? `보유여부: ${filter.status === "보유" ? "보유중" : "매도완료"}`
    : "보유여부";
  const partyLabel = isParty ? `정당: ${filter.party}` : "정당";

  const chipBase =
    "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer";
  const activeStyle = "border-primary bg-primary text-primary-foreground";
  const inactiveStyle = "border-border bg-background text-foreground hover:bg-accent";

  return (
    <nav
      ref={navRef}
      aria-label="지도 필터"
      className="relative z-20 flex shrink-0 items-center gap-2 border-b bg-background px-3 py-2"
    >
      {/* 1. 전체 */}
      <Link
        to="/"
        search={{}}
        replace
        onClick={() => {
          setOpenMenu(null);
          onChange();
        }}
        aria-current={isAll ? "true" : undefined}
        className={`${chipBase} ${isAll ? activeStyle : inactiveStyle}`}
      >
        전체
      </Link>

      {/* 2. 보유여부 드롭다운 */}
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
            className="absolute left-0 top-full mt-1.5 min-w-[132px] overflow-hidden rounded-xl border bg-popover p-1 shadow-lg"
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
            className="absolute left-0 top-full mt-1.5 max-h-64 min-w-[152px] overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg"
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
