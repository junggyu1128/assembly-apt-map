import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Map as MapIcon, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ApartmentSheet } from "@/components/ApartmentSheet";
import { KakaoMap, preloadKakao } from "@/components/KakaoMap";
import { MapFilterChips } from "@/components/MapFilterChips";
import { MapSearchBar, type FocusLocation } from "@/components/MapSearchBar";
import { MemberSearch } from "@/components/MemberSearch";
import { NoticeDialog } from "@/components/NoticeDialog";
import { SupportRequestModal } from "@/components/SupportRequestModal";
import {
  DEFAULT_PRICE_RANGE,
  PriceRangeFilter,
  filterApartmentsByPriceRange,
  type PriceRange,
} from "@/components/PriceRangeFilter";
import { StatsDashboard } from "@/components/StatsDashboard";
import { DISCLAIMER, type Dataset } from "@/data/holdings";
import { filterApartments, normalizeDataset, type MapFilterState } from "@/lib/holdings";
import { chartCacheQuery, datasetQuery, readCachedDataset } from "@/lib/holdings-data";
import { DEFAULT_MAP_FILTER } from "@/lib/map-filter-defaults";

const TITLE = "정치인따라강남가자 | 국회의원 보유 아파트 지도";
const DESCRIPTION = "국회의원이 보유한 아파트를 지도와 의원별 이력으로 한눈에 확인하세요.";

interface HomeSearch {
  tab?: "members" | "stats";
  /** 기준 범위: 기본값은 현직(최신 대수), 'all'이면 역대 전체 포함 */
  scope?: "all";
  /** 지도 필터: 보유중만 / 매도 / 퇴직 시 보유 */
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

function isValidKoreaCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 33.0 &&
    lat <= 38.65 &&
    lng >= 124.5 &&
    lng <= 131.0
  );
}

function Index() {
  const { tab, scope, show, party, apt, member } = Route.useSearch();
  const navigate = useNavigate();
  const activeTab = tab === "members" || tab === "stats" ? tab : "map";
  const isMap = activeTab === "map";

  const [selectedId, setSelectedId] = useState<string | null>(apt ?? null);
  const [focusLocation, setFocusLocation] = useState<FocusLocation | null>(null);
  const [priceRange, setPriceRange] = useState<PriceRange>(DEFAULT_PRICE_RANGE);
  const [cachedRaw, setCachedRaw] = useState<Dataset | undefined>(undefined);
  const [allowChartCache, setAllowChartCache] = useState(false);
  const searchMoveSeqRef = useRef(0);

  // 앱 진입 즉시 카카오맵 SDK 병렬 프리로드 + localStorage 캐시 즉시 복원(SSR 하이드레이션 안전)
  useEffect(() => {
    preloadKakao();
    const cached = readCachedDataset();
    if (cached) setCachedRaw(cached.data);
  }, []);

  const { data: fetchedRaw, isError, refetch } = useQuery(datasetQuery);
  const rawData = fetchedRaw ?? cachedRaw;

  // 초기 지도·데이터 로딩 속도를 위해 20년 차트 캐시 프리로드는 데이터 로드 직후(0.8초)로 지연
  useEffect(() => {
    if (!rawData) return;
    if (selectedId) {
      setAllowChartCache(true);
      return;
    }
    const timer = setTimeout(() => setAllowChartCache(true), 800);
    return () => clearTimeout(timer);
  }, [rawData, selectedId]);

  const { data: chartCacheMap } = useQuery({
    ...chartCacheQuery,
    enabled: Boolean(rawData) && allowChartCache,
  });

  // 최초 진입 시(쿼리 파라미터 없음) 기본 필터를 현직(22대) + 보유(?show=held)로 1회 설정
  const didInitFilterRef = useRef(false);
  const shouldApplyDefaultHeld =
    !didInitFilterRef.current && isMap && !show && !scope && !party && !apt && !member;

  useEffect(() => {
    if (didInitFilterRef.current || !isMap) return;
    didInitFilterRef.current = true;
    if (!show && !scope && !party && !apt && !member) {
      void navigate({ to: "/", search: { show: "held" }, replace: true });
    }
  }, [isMap, show, scope, party, apt, member, navigate]);

  // 동일 단지 통합 + 중복 제거 + 매도 내역 제외 + 전직 의원 퇴직 시 보유 정규화
  const data = useMemo(() => (rawData ? normalizeDataset(rawData) : undefined), [rawData]);

  // 전체 보유 내역 중 가장 최신 실거래가 업데이트 기준 일자 (각 메뉴 우측 상단 공통 표기)
  const latestDealDate = useMemo(() => {
    if (!data) return null;
    let maxDate = "";
    for (const h of data.holdings) {
      if (h.recentDealDate && h.recentDealDate > maxDate) {
        maxDate = h.recentDealDate;
      }
    }
    return maxDate ? maxDate.replace(/-/g, ".") : null;
  }, [data]);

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

  const effectiveShow = shouldApplyDefaultHeld ? "held" : show;
  const filter = useMemo<MapFilterState>(() => {
    const status =
      effectiveShow === "held"
        ? "보유"
        : effectiveShow === "sold"
          ? "매도"
          : effectiveShow === "retired"
            ? "퇴직 시 보유"
            : undefined;
    return {
      scope: scope === "all" ? "all" : DEFAULT_MAP_FILTER.scope,
      ...(status ? { status } : {}),
      ...(party ? { party } : {}),
    };
  }, [scope, effectiveShow, party]);

  const shown = useMemo(() => (data ? filterApartments(data, filter) : []), [data, filter]);
  const shownWithPrice = useMemo(
    () => (data ? filterApartmentsByPriceRange(data, shown, priceRange, chartCacheMap) : []),
    [data, shown, priceRange, chartCacheMap],
  );

  const filterSearch = {
    ...(scope ? { scope } : {}),
    ...(show ? { show } : {}),
    ...(party ? { party } : {}),
  };

  const handleSelectSearchedApartment = (
    aptId: string,
    coords?: { lat: number; lng: number; label: string },
  ) => {
    if (!data) return;
    if (!shownWithPrice.some((a) => a.id === aptId)) {
      setPriceRange(DEFAULT_PRICE_RANGE);
    }
    const inCurrentFilter = shown.some((a) => a.id === aptId);
    if (!inCurrentFilter) {
      didInitFilterRef.current = true;
      void navigate({ to: "/", search: { scope: "all" }, replace: true });
    } else if (!isMap) {
      // 국회의원별 조회·통계 탭에서 현재 필터 내 아파트를 클릭해도 항상 지도 탭으로 전환
      didInitFilterRef.current = true;
      void navigate({ to: "/", search: { ...filterSearch }, replace: true });
    }
    setSelectedId(aptId);
    const aptObj = data.apartments.find((a) => a.id === aptId);
    const lat = coords?.lat ?? aptObj?.lat;
    const lng = coords?.lng ?? aptObj?.lng;
    if (typeof lat === "number" && typeof lng === "number" && isValidKoreaCoord(lat, lng)) {
      searchMoveSeqRef.current += 1;
      setFocusLocation({
        lat,
        lng,
        label: coords?.label ?? aptObj?.name ?? "",
        level: 4,
        seq: searchMoveSeqRef.current,
        keepSelected: true,
      });
    }
  };

  const tabClass = (active: boolean) =>
    `flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold transition-colors ${
      active ? "text-primary" : "text-muted-foreground hover:text-foreground"
    }`;

  return (
    <div className="min-h-dvh bg-secondary">
      <div className="mx-auto flex h-dvh max-w-[480px] flex-col overflow-hidden bg-background shadow-sheet">

        <header className="flex shrink-0 items-center justify-between gap-2 border-b bg-background px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <img src="/favicon.png" alt="" className="size-8 shrink-0 object-contain" />
            <div className="min-w-0">
              <h1 className="truncate text-base font-extrabold leading-tight tracking-tight text-foreground">
                정치인따라강남가자
              </h1>
              <p className="truncate text-[10px] text-muted-foreground">국회의원 보유 아파트 현황</p>
            </div>
          </div>
          {latestDealDate && (
            <span className="shrink-0 whitespace-nowrap rounded-md bg-muted px-2 py-1 text-[10px] font-semibold text-muted-foreground">
              실거래 기준 {latestDealDate}
            </span>
          )}
        </header>

        <main className="relative min-h-0 flex-1">
          <div className={isMap ? "flex h-full flex-col" : "hidden"}>
            <div className="relative z-50 flex shrink-0 items-center gap-2 border-b bg-background px-3 py-2">
              <div className="min-w-0 flex-1">
                <MapSearchBar
                  apartments={data?.apartments ?? []}
                  onSelectApartment={handleSelectSearchedApartment}
                  onMoveToLocation={(loc) => {
                    setSelectedId(null);
                    setFocusLocation(loc);
                  }}
                />
              </div>
              <div className="shrink-0">
                <PriceRangeFilter value={priceRange} onChange={setPriceRange} />
              </div>
            </div>

            <div className="map-filter-chips-host relative z-30 shrink-0">
              {data ? (
                <MapFilterChips data={data} filter={filter} onChange={() => setSelectedId(null)} />
              ) : (
                <div className="h-[41px] border-b bg-background" aria-hidden />
              )}
            </div>

            <div className="relative z-0 isolate min-h-0 flex-1 overflow-hidden">
              <KakaoMap
                data={data}
                shown={shownWithPrice}
                selectedId={selectedId}
                visible={isMap}
                onSelect={setSelectedId}
                focusLocation={focusLocation}
              />

              {!data && !isError && (
                <p
                  role="status"
                  className="pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border bg-card/95 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-sm"
                >
                  아파트 데이터를 불러오는 중…
                </p>
              )}

              {!data && isError && (
                <div className="absolute inset-x-4 top-3 z-10 flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs text-muted-foreground shadow-sm">
                  <span>데이터를 불러오지 못했습니다.</span>
                  <button
                    type="button"
                    onClick={() => refetch()}
                    className="shrink-0 rounded-md bg-primary px-2.5 py-1 font-semibold text-primary-foreground"
                  >
                    다시 시도
                  </button>
                </div>
              )}

              {data && shownWithPrice.length === 0 && (
                <p
                  role="status"
                  className="absolute inset-x-4 top-3 z-10 rounded-lg border bg-card px-3 py-2 text-center text-xs text-muted-foreground shadow-sm"
                >
                  조건에 맞는 아파트가 없습니다.
                </p>
              )}

              {data && (
                <ApartmentSheet
                  data={data}
                  apartmentId={selectedId}
                  onClose={() => setSelectedId(null)}
                  onSelectMember={(_memberId, memberName) => {
                    setSelectedId(null);
                    void navigate({
                      to: "/",
                      search: { ...filterSearch, tab: "members", member: memberName },
                    });
                  }}
                />
              )}
            </div>
          </div>

          {!isMap && !data && (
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

          {data && activeTab === "members" && (
            <MemberSearch
              data={data}
              initialQuery={member ?? ""}
              onSelectApartment={(aptId) => handleSelectSearchedApartment(aptId)}
            />
          )}
          {data && activeTab === "stats" && (
            <StatsDashboard
              data={data}
              onSelectApartment={(aptId) => {
                setPriceRange(DEFAULT_PRICE_RANGE);
                setSelectedId(aptId);
                void navigate({ to: "/", search: { scope: "all" } });
              }}
              onSelectMember={(memberName) => {
                void navigate({ to: "/", search: { tab: "members", member: memberName } });
              }}
            />
          )}
        </main>

        <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t bg-background px-3 py-1">
          <p className="min-w-0 text-[10px] leading-tight text-muted-foreground">{DISCLAIMER}</p>
          <div className="flex shrink-0 items-center gap-1.5">
            <SupportRequestModal />
            <NoticeDialog />
          </div>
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
