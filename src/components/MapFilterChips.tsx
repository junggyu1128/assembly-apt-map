import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; maxHeight: number }>({
    top: 140,
    left: 12,
    maxHeight: 280,
  });

  const scopeBtnRef = useRef<HTMLButtonElement>(null);
  const statusBtnRef = useRef<HTMLButtonElement>(null);
  const partyBtnRef = useRef<HTMLButtonElement>(null);
  const currentTerm = useMemo(() => latestAssemblyTerm(data), [data]);

  const parties = useMemo(() => {
    const set = new Set<string>();
    for (const m of data.members) {
      const p = (m.party ?? "").trim();
      if (p && p !== "미기재" && p !== "미분류") set.add(p);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ko"));
  }, [data.members]);

  const getAnchor = useCallback((menu: OpenMenu): HTMLElement | null => {
    if (menu === "scope") return scopeBtnRef.current;
    if (menu === "status") return statusBtnRef.current;
    if (menu === "party") return partyBtnRef.current;
    return null;
  }, []);

  const updateMenuPosition = useCallback(
    (menu: OpenMenu) => {
      if (!menu || typeof window === "undefined") return;
      const anchor = getAnchor(menu);
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const top = Math.max(8, Math.round(rect.bottom + 6));
      const left = Math.max(8, Math.min(Math.round(rect.left), window.innerWidth - 180));
      const maxHeight = Math.max(180, window.innerHeight - top - 16);
      setMenuPos({ top, left, maxHeight });
    },
    [getAnchor],
  );

  const toggleMenu = (menu: OpenMenu) => {
    if (openMenu === menu) {
      setOpenMenu(null);
    } else {
      setOpenMenu(menu);
      updateMenuPosition(menu);
    }
  };

  useEffect(() => {
    if (!openMenu) return;
    updateMenuPosition(openMenu);
    const onResize = () => updateMenuPosition(openMenu);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu, updateMenuPosition]);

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

  // 단일 캡슐 스타일 (배경·모서리를 바깥 컨테이너 1곳에만 지정)
  const pillBase =
    "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border text-xs font-semibold transition-colors";
  const pillInactive = `${pillBase} border-border bg-background text-foreground hover:bg-accent`;
  const pillActive = `${pillBase} border-primary bg-primary text-primary-foreground`;

  const dropdownPortal =
    openMenu && typeof document !== "undefined"
      ? createPortal(
          <>
            <div
              aria-hidden
              onClick={() => setOpenMenu(null)}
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
              {openMenu === "scope" && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => applySearch({ scope: undefined, show: currentShow, party: filter.party })}
                    className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-accent ${
                      !currentScope ? "bg-primary/10 font-bold text-primary" : "text-foreground"
                    }`}
                  >
                    현직({currentTerm}대)
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => applySearch({ scope: "all", show: currentShow, party: filter.party })}
                    className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-accent ${
                      currentScope === "all" ? "bg-primary/10 font-bold text-primary" : "text-foreground"
                    }`}
                  >
                    역대 전체
                  </button>
                </>
              )}

              {openMenu === "status" &&
                [
                  { label: "전체", value: undefined },
                  { label: "보유", value: "held" as const },
                  { label: "매도완료", value: "sold" as const },
                  { label: "퇴직 시 보유", value: "retired" as const },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    role="menuitem"
                    onClick={() => applySearch({ scope: currentScope, show: opt.value, party: filter.party })}
                    className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-accent ${
                      currentShow === opt.value ? "bg-primary/10 font-bold text-primary" : "text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}

              {openMenu === "party" && (
                <>
                  <button
                    type="button"
                    role="menuitem"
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
                      role="menuitem"
                      onClick={() => applySearch({ scope: currentScope, show: currentShow, party: p })}
                      className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-accent ${
                        filter.party === p ? "bg-primary/10 font-bold text-primary" : "text-foreground"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </>
              )}
            </div>
          </>,
          document.body,
        )
      : null;

  return (
    <div className="relative flex flex-wrap items-center gap-1.5 border-b bg-background px-3 py-2">
      {/* 1) 기준 범위 (현직 / 역대 전체) */}
      <button
        ref={scopeBtnRef}
        type="button"
        onClick={() => toggleMenu("scope")}
        aria-expanded={openMenu === "scope"}
        aria-haspopup="menu"
        className={`${currentScope ? pillActive : pillInactive} gap-1 px-3`}
      >
        <span>{scopeLabel}</span>
        <ChevronDown className="size-3.5 opacity-80" />
      </button>

      {/* 2) 보유여부 (단일 파란색 캡슐: 텍스트=드롭다운, X=해제) */}
      {currentShow ? (
        <div className={`${pillActive} overflow-hidden`}>
          <button
            ref={statusBtnRef}
            type="button"
            onClick={() => toggleMenu("status")}
            aria-expanded={openMenu === "status"}
            aria-haspopup="menu"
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
          ref={statusBtnRef}
          type="button"
          onClick={() => toggleMenu("status")}
          aria-expanded={openMenu === "status"}
          aria-haspopup="menu"
          className={`${pillInactive} gap-1 px-3`}
        >
          <span>보유여부</span>
          <ChevronDown className="size-3.5 opacity-80" />
        </button>
      )}

      {/* 3) 정당 (단일 캡슐) */}
      {filter.party ? (
        <div className={`${pillActive} overflow-hidden`}>
          <button
            ref={partyBtnRef}
            type="button"
            onClick={() => toggleMenu("party")}
            aria-expanded={openMenu === "party"}
            aria-haspopup="menu"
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
          ref={partyBtnRef}
          type="button"
          onClick={() => toggleMenu("party")}
          aria-expanded={openMenu === "party"}
          aria-haspopup="menu"
          className={`${pillInactive} gap-1 px-3`}
        >
          <span>정당</span>
          <ChevronDown className="size-3.5 opacity-80" />
        </button>
      )}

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

      {dropdownPortal}
    </div>
  );
}
