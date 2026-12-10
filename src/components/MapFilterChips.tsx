import { Link } from "@tanstack/react-router";
import type { Dataset } from "@/data/holdings";
import { partyList, type MapFilter } from "@/lib/holdings";

interface MapFilterChipsProps {
  data: Dataset;
  filter: MapFilter;
  /** 필터를 바꿀 때 (열려 있던 상세 카드를 닫는 데 씁니다) */
  onChange: () => void;
}

export function MapFilterChips({ data, filter, onChange }: MapFilterChipsProps) {
  const chips: { label: string; search: { show?: "held" | "sold"; party?: string }; active: boolean }[] = [
    { label: "전체", search: {}, active: filter.kind === "all" },
    {
      label: "보유중만 보기",
      search: { show: "held" },
      active: filter.kind === "status" && filter.status === "보유",
    },
    {
      label: "매도완료만 보기",
      search: { show: "sold" },
      active: filter.kind === "status" && filter.status === "매도",
    },
    ...partyList(data).map((party) => ({
      label: party,
      search: { party },
      active: filter.kind === "party" && filter.party === party,
    })),
  ];

  return (
    <nav
      aria-label="지도 필터"
      className="flex shrink-0 gap-1.5 overflow-x-auto border-b bg-background px-3 py-2 [scrollbar-width:none]"
    >
      {chips.map((chip) => (
        <Link
          key={chip.label}
          to="/"
          search={chip.search}
          replace
          onClick={onChange}
          aria-current={chip.active ? "true" : undefined}
          className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
            chip.active
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-background text-foreground hover:bg-accent"
          }`}
        >
          {chip.label}
        </Link>
      ))}
    </nav>
  );
}
