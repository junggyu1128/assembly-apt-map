import { Building2, TrendingUp, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { MemberAvatar } from "@/components/MemberAvatar";
import type { Dataset } from "@/data/holdings";
import {
  computeDashboardStats,
  formatPrice,
  formatPriceDiff,
  formatPyeong,
} from "@/lib/holdings";

interface StatsDashboardProps {
  data: Dataset;
  onSelectApartment: (apartmentId: string) => void;
  onSelectMember: (memberName: string) => void;
}

export function StatsDashboard({
  data,
  onSelectApartment,
  onSelectMember,
}: StatsDashboardProps) {
  const stats = useMemo(() => computeDashboardStats(data), [data]);
  const [rankTab, setRankTab] = useState<"members" | "apartments" | "multi">("members");

  return (
    <div className="h-full space-y-4 overflow-y-auto bg-muted p-4">
      {/* 1. 전체 요약 KPI 카드 */}
      <section aria-label="전체 요약 통계" className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border bg-card p-3.5 shadow-sm">
          <p className="text-[11px] font-medium text-muted-foreground">현직 보유 아파트</p>
          <p className="mt-1 text-xl font-extrabold text-primary">{stats.totalActiveHoldings}채</p>
          <p className="mt-0.5 text-[10px] text-muted-foreground">
            의원 {stats.totalOwnersCount}명 보유
          </p>
        </div>
        <div className="rounded-xl border bg-card p-3.5 shadow-sm">
          <p className="text-[11px] font-medium text-muted-foreground">다주택 의원</p>
          <p className="mt-1 text-xl font-extrabold text-foreground">{stats.multiOwnersCount}명</p>
          <p className="mt-0.5 text-[10px] text-muted-foreground">2채 이상 보유 가구</p>
        </div>
      </section>

      {/* 2. 정당별 보유 현황 대시보드 */}
      <section aria-label="정당별 보유 현황" className="rounded-xl border bg-card p-4 shadow-sm">
        <div className="flex items-center gap-1.5">
          <Users className="size-4 text-primary" />
          <h2 className="text-sm font-bold text-foreground">정당별 보유 현황 대시보드</h2>
        </div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          현재 보유중인 아파트 건수 및 추정 시세 합계 (최근 실거래가 우선 반영)
        </p>

        {stats.partyStats.length > 0 && (
          <div className="mt-3 space-y-2 rounded-lg border bg-background/60 p-3">
            {(() => {
              const maxCount = Math.max(1, ...stats.partyStats.map((x) => x.activeHoldingsCount));
              return stats.partyStats.map((p) => {
                const pct = Math.max(2, Math.round((p.activeHoldingsCount / maxCount) * 100));
                return (
                  <div key={p.party} className="grid grid-cols-[88px_minmax(0,1fr)_44px] items-center gap-2 text-xs">
                    <span className="truncate font-semibold text-foreground" title={p.party}>
                      {p.party}
                    </span>
                    <div className="h-4 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="text-right font-bold text-primary">
                      {p.activeHoldingsCount}채
                    </span>
                  </div>
                );
              });
            })()}
          </div>
        )}

        <div className="mt-3 overflow-x-auto rounded-lg border">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                <th className="px-2.5 py-2 font-medium">정당</th>
                <th className="px-2 py-2 text-right font-medium">보유수</th>
                <th className="px-2 py-2 text-right font-medium">다주택</th>
                <th className="px-2 py-2 text-right font-medium">1인당 평균</th>
                <th className="px-2 py-2 text-right font-medium">총 시세</th>
              </tr>
            </thead>
            <tbody>
              {stats.partyStats.map((p) => (
                <tr key={p.party} className="border-t">
                  <td className="px-2.5 py-2 font-bold text-foreground">{p.party}</td>
                  <td className="px-2.5 py-2 text-right font-semibold text-primary">
                    {p.activeHoldingsCount}채
                  </td>
                  <td className="px-2.5 py-2 text-right text-muted-foreground">
                    {p.multiOwnerCount}명
                  </td>
                  <td className="px-2.5 py-2 text-right font-medium text-foreground">
                    {formatPrice(p.avgEstimatedPerOwnerEok)}
                  </td>
                  <td className="px-2.5 py-2 text-right font-bold text-foreground">
                    {formatPrice(p.totalEstimatedEok)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. 세부 랭킹 탭 전환 */}
      <section aria-label="보유 현황 랭킹" className="rounded-xl border bg-card p-4 shadow-sm">
        <div className="flex gap-1.5 rounded-lg bg-muted p-1">
          <button
            type="button"
            onClick={() => setRankTab("members")}
            className={`flex-1 rounded-md py-1.5 text-xs font-bold transition-colors ${
              rankTab === "members"
                ? "bg-background text-primary shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            자산 상위 의원
          </button>
          <button
            type="button"
            onClick={() => setRankTab("apartments")}
            className={`flex-1 rounded-md py-1.5 text-xs font-bold transition-colors ${
              rankTab === "apartments"
                ? "bg-background text-primary shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            최고가 단지
          </button>
          <button
            type="button"
            onClick={() => setRankTab("multi")}
            className={`flex-1 rounded-md py-1.5 text-xs font-bold transition-colors ${
              rankTab === "multi"
                ? "bg-background text-primary shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            다주택 의원
          </button>
        </div>

        {rankTab === "members" && (
          <div className="mt-3 space-y-2">
            <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <TrendingUp className="size-3.5 text-primary" />
              보유 아파트 추정 시세(실거래가 우선) 합계 상위 TOP 15
            </p>
            <ol className="divide-y">
              {stats.topMembersByAsset.slice(0, 15).map((item, idx) => (
                <li key={item.member.id}>
                  <button
                    type="button"
                    onClick={() => onSelectMember(item.member.name)}
                    className="grid w-full grid-cols-[20px_32px_minmax(0,1fr)_auto] items-center gap-2 py-2.5 text-left transition-colors hover:bg-accent/50"
                  >
                    <span
                      className={`text-xs font-extrabold ${
                        idx < 3 ? "text-primary" : "text-muted-foreground"
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <MemberAvatar
                      name={item.member.name}
                      party={item.member.party}
                      photoUrl={item.member.photoUrl}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-foreground">{item.member.name}</span>
                        <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                          {item.member.party}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {item.activeCount}채
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.holdings
                          .filter((h) => h.status === "보유")
                          .map((h) => h.apartment.name)
                          .join(", ")}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-extrabold text-primary">
                        {formatPrice(item.totalEstimatedEok)}
                      </p>
                      {Math.abs(item.totalGainEok) >= 0.1 && (
                        <p
                          className={`text-[10px] font-semibold ${
                            item.totalGainEok > 0 ? "text-rose-600" : "text-blue-600"
                          }`}
                        >
                          신고가 대비 {formatPriceDiff(item.totalGainEok)}
                        </p>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}

        {rankTab === "apartments" && (
          <div className="mt-3 space-y-2">
            <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Building2 className="size-3.5 text-primary" />
              국회의원 보유 아파트 중 시세 상위 TOP 10 (클릭 시 지도로 이동)
            </p>
            <ol className="divide-y">
              {stats.topApartments.map((item, idx) => (
                <li key={item.apartment.id}>
                  <button
                    type="button"
                    onClick={() => onSelectApartment(item.apartment.id)}
                    className="grid w-full grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-2 py-2.5 text-left transition-colors hover:bg-accent/50"
                  >
                    <span
                      className={`text-xs font-extrabold ${
                        idx < 3 ? "text-primary" : "text-muted-foreground"
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-foreground">
                        {item.apartment.name}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.holders.map((h) => `${h.member.name}(${h.member.party})`).join(", ")} ·{" "}
                        {formatPyeong(item.area)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-extrabold text-primary">
                        {formatPrice(item.displayPriceEok)}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {item.isRecentTrade ? "최근 실거래" : "신고가"}
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}

        {rankTab === "multi" && (
          <div className="mt-3 space-y-2">
            <p className="text-[11px] text-muted-foreground">
              본인·배우자·직계존비속 합산 2채 이상 보유 의원 ({stats.multiOwnersCount}명)
            </p>
            <ol className="divide-y">
              {stats.multiOwners.map((item, idx) => (
                <li key={item.member.id}>
                  <button
                    type="button"
                    onClick={() => onSelectMember(item.member.name)}
                    className="grid w-full grid-cols-[20px_32px_minmax(0,1fr)_auto] items-center gap-2 py-2.5 text-left transition-colors hover:bg-accent/50"
                  >
                    <span className="text-xs font-extrabold text-muted-foreground">{idx + 1}</span>
                    <MemberAvatar
                      name={item.member.name}
                      party={item.member.party}
                      photoUrl={item.member.photoUrl}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-foreground">{item.member.name}</span>
                        <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                          {item.member.party}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.holdings
                          .filter((h) => h.status === "보유")
                          .map((h) => `${h.apartment.name}(${h.ownership})`)
                          .join(" · ")}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-extrabold text-primary">
                        {item.activeCount}채
                      </span>
                      <p className="mt-0.5 text-[11px] font-semibold text-foreground">
                        합계 {formatPrice(item.totalEstimatedEok)}
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>
    </div>
  );
}
