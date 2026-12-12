import type { HoldingStatus } from "@/data/holdings";

interface StatusBadgeProps {
  status: HoldingStatus;
  /** 퇴직 시 보유일 때 기준 연월 표시용 (예: "2020-05-29" -> "퇴직 시 보유 (2020.05 기준)") */
  date?: string;
}

export function StatusBadge({ status, date }: StatusBadgeProps) {
  const ym = date && date.length >= 7 ? `${date.slice(0, 4)}.${date.slice(5, 7)}` : "";
  const label =
    status === "퇴직 시 보유" && ym ? `퇴직 시 보유 (${ym} 기준)` : status;

  const styleClass =
    status === "보유"
      ? "bg-primary/10 text-primary"
      : status === "퇴직 시 보유"
        ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
        : "bg-sold/10 text-sold";

  return (
    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${styleClass}`}>
      {label}
    </span>
  );
}
