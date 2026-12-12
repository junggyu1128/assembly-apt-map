import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Map as MapIcon, Settings, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ApartmentSheet } from "@/components/ApartmentSheet";
import { KakaoMap } from "@/components/KakaoMap";
import { MapFilterChips } from "@/components/MapFilterChips";
import { MemberSearch } from "@/components/MemberSearch";
import { NoticeDialog } from "@/components/NoticeDialog";
import { StatsDashboard } from "@/components/StatsDashboard";
import { DISCLAIMER } from "@/data/holdings";
import { filterApartments, normalizeDataset, type MapFilter } from "@/lib/holdings";
import { datasetQuery } from "@/lib/holdings-data";

const TITLE = "정치인따라강남가자 | 국회의원 보유 아파트 지도";
const DESCRIPTION = "국회의원이 보유·매도한 아파트를 지도와 의원별 이력으로 한눈에 확인하세요.";

interface HomeSearch {
  tab?: "members" | "stats";
  /** 기준 범위: 기본값은 현직(최신 대수), 'all'이면 역대 전체 포함 */
  scope?: "all";
  /** 지도 필터: 보유중만 / 매도완료만 / 퇴직 시 보유 */
  show?: "held" | "sold" | "retired";
  /** 지도 필터: 정당 */
  party?: string;
  /** 공유 링크로 바로 열 아파트 ID */
  apt?: string;
  /** 공유 링크로 바로 검색할 의원명 */
  member?: string;
}

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): HomeSearch => {
    const show = search["show"];
    const scope = search["scope"];
    const party = search["party"];
    const tab = search["tab"];
    const apt = search["apt"];
    const member = search["member"];
    return {
      ...(tab === "members" || tab === "stats" ? { tab } : {}),
      ...(scope === "all" ? { scope } : {}),
      ...(show === "held" || show === "sold" || show === "retired" ? { show } : {}),
      ...(typeof party === "string" && party !== "" ? { party } : {}),
      ...(typeof apt === "string" && apt !== "" ? { apt } : {}),
      ...(typeof member === "string" && member !== "" ? { member } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const { tab, scope, show, party, apt, member } = Route.useSearch();
  const navigate = useNavigate();
  const activeTab = tab === "members" || tab === "stats" ? tab : "map";
  const isMap = activeTab === "map";

  const [selectedId, setSelectedId] = useState<string | null>(apt ?? null);
  const { data: rawData, isError, refetch } = useQuery(datasetQuery);

  // 동일 단지 통합 + 전직 의원 미매도 최종 이력('퇴직 시 보유') 자동 정규화
  const data = useMemo(() => (rawData ? normalizeDataset(rawData) : undefined), [rawData]);

  useEffect(() => {
    if (!apt || !data) return;
    const exists = data.apartments.some((a) => a.id === apt);
    if (exists) {
      setSelectedId(apt);
    } else {
      const orig = rawData?.apartments.find((a) => a.id === apt);
      if (orig) {
        const matched = data.apartments.find(
          (a) => a.address === orig.address && (a.name.includes(orig.name) || orig.name.includes(a.name)),
        );
        if (matched) setSelectedId(matched.id);
      }
    }
  }, [apt, data, rawData]);

  const filter = useMemo<MapFilter>(() => {
    if (show) {
      const status =
        show === "held" ? "보유" : show === "sold" ? "매도" : ("퇴직 시 보유" as const);
      return { kind: "status", status };
    }
    if (party) return { kind: "party", party };
    if (scope === "all") return { kind: "all" };
    return { kind: "current" };
  }, [scope, show, party]);

  const shown = useMemo(() => (data ? filterApartments(data, filter) : []), [data, filter]);
  const filterSearch = {
    ...(scope ? { scope } : {}),
    ...(show ? { show } : {}),
    ...(!show && party ? { party } : {}),
  };

  const tabClass = (active: boolean) =>
    `flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold transition-colors ${
      active ? "text-primary" : "text-muted-foreground hover:text-foreground"
    }`;

  return (
    <div className="min-h-dvh bg-secondary">
      <div className="mx-auto flex h-dvh max-w-[480px] flex-col overflow-hidden bg-background shadow-sheet">
        <header className="flex shrink-0 items-center gap-2 border-b bg-background px-4 py-3">
          <img src="/favicon.svg" alt="" className="size-6" />
          <h1 className="text-base font-extrabold tracking-tight text-foreground">정치인따라강남가자</h1>
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            국회의원 보유 아파트 현황
          </span>
          <Link
            to="/admin"
            aria-label="관리자 페이지"
            className="shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Settings className="size-4" />
          </Link>
        </header>

        <main className="relative min-h-0 flex-1">
          {data ? (
            <>
              <div className={isMap ? "flex h-full flex-col" : "hidden"}>
                <MapFilterChips data={data} filter={filter} onChange={() => setSelectedId(null)} />
                <div className="relative min-h-0 flex-1 overflow-hidden">
                  <KakaoMap
                    data={data}
                    shown={shown}
                    selectedId={selectedId}
                    visible={isMap}
                    onSelect={setSelectedId}
                  />
                  {shown.length === 0 && (
                    <p
                      role="status"
                      className="absolute inset-x-4 top-3 z-10 rounded-lg border bg-card px-3 py-2 text-center text-xs text-muted-foreground shadow-sm"
                    >
                      조건에 맞는 아파트가 없습니다.
                    </p>
                  )}
                  <ApartmentSheet data={data} apartmentId={selectedId} onClose={() => setSelectedId(null)} />
                </div>
              </div>
              {activeTab === "members" && <MemberSearch data={data} initialQuery={member ?? ""} />}
              {activeTab === "stats" && (
                <StatsDashboard
                  data={data}
                  onSelectApartment={(aptId) => {
                    setSelectedId(aptId);
                    void navigate({ to: "/", search: { scope: "all" } });
                  }}
                  onSelectMember={(memberName) => {
                    void navigate({ to: "/", search: { tab: "members", member: memberName } });
                  }}
                />
              )}
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 bg-muted px-6 text-center text-sm text-muted-foreground">
              {isError ? (
                <>
                  <p>데이터를 불러오지 못했습니다.</p>
                  <button
                    type="button"
                    onClick={() => refetch()}
                    className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
                  >
                    다시 시도
                  </button>
                </>
              ) : (
                <p>데이터를 불러오는 중…</p>
              )}
            </div>
          )}
        </main>

        <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t bg-background px-3 py-1">
          <p className="min-w-0 text-[10px] leading-tight text-muted-foreground">{DISCLAIMER}</p>
          <NoticeDialog />
        </div>

        <nav aria-label="메뉴" className="flex shrink-0 border-t bg-background">
          <Link to="/" search={filterSearch} className={tabClass(isMap)} aria-current={isMap ? "page" : undefined}>
            <MapIcon className="size-5" />
            지도 보기
          </Link>
          <Link
            to="/"
            search={{ ...filterSearch, tab: "members" }}
            className={tabClass(activeTab === "members")}
            aria-current={activeTab === "members" ? "page" : undefined}
          >
            <Users className="size-5" />
            국회의원별 조회
          </Link>
          <Link
            to="/"
            search={{ tab: "stats" }}
            className={tabClass(activeTab === "stats")}
            aria-current={activeTab === "stats" ? "page" : undefined}
          >
            <BarChart3 className="size-5" />
            통계·순위
          </Link>
        </nav>
      </div>
    </div>
  );
}
