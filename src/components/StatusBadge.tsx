import type { HoldingStatus } from "@/data/holdings";

export function StatusBadge({ status }: { status: HoldingStatus }) {
  return (
    <span
      className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
        status === "보유" ? "bg-primary/10 text-primary" : "bg-sold/10 text-sold"
      }`}
    >
      {status}
    </span>
  );
}
