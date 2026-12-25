import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Lock, LogOut, MapPin, RefreshCw, Trash2, Upload } from "lucide-react";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { geocodeAddress, isGenericApartmentName, resolveApartmentFromAddress } from "@/components/KakaoMap";
import { StatusBadge } from "@/components/StatusBadge";
import { DISCLAIMER } from "@/data/holdings";
import { supabase } from "@/integrations/supabase/client";
import { AdminSupportRequests } from "@/components/AdminSupportRequests";
import { AnnualAssetUpload } from "@/components/AnnualAssetUpload";
import { allHoldings, formatManwon, formatPrice, formatTerms } from "@/lib/holdings";
import { datasetQuery } from "@/lib/holdings-data";
import { updateRecentPrices } from "@/lib/real-price.functions";
import { parseMolitTradeFiles, saveMolitTrades, type TradeImportSummary } from "@/lib/trade-import";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "관리자 | 정치인따라강남가자" },
      { name: "description", content: "국회의원 아파트 데이터를 관리하는 관리자 페이지" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminPage,
});

const UNLOCK_KEY = "admin-unlocked";
const UNLOCK_AT_KEY = "admin-unlocked-at";
const LOCK_TTL_MS = 30 * 60 * 1000; // 30분 무활동 자동 재잠금
const FAIL_KEY = "admin-pw-fail";
const BLOCK_UNTIL_KEY = "admin-pw-block-until";

function AdminPage() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const admin = useQuery({
    queryKey: ["is-admin", user.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("has_role", { _user_id: user.id, _role: "admin" });
      if (error) throw new Error(error.message);
      return data === true;
    },
  });

  // 비밀번호를 맞힌 뒤에만 관리 기능을 보여 줍니다. 이 탭을 닫으면 다시 잠깁니다.
  const [unlocked, setUnlocked] = useState(() => {
    const ok = sessionStorage.getItem(UNLOCK_KEY) === user.id;
    const at = Number(sessionStorage.getItem(UNLOCK_AT_KEY) ?? "0");
    if (!ok || !at || Date.now() - at > LOCK_TTL_MS) {
      sessionStorage.removeItem(UNLOCK_KEY);
    sessionStorage.removeItem(UNLOCK_AT_KEY);
      sessionStorage.removeItem(UNLOCK_AT_KEY);
      return false;
    }
    return true;
  });
  const unlock = () => {
    sessionStorage.setItem(UNLOCK_KEY, user.id);
    sessionStorage.setItem(UNLOCK_AT_KEY, String(Date.now()));
    sessionStorage.removeItem(FAIL_KEY);
    sessionStorage.removeItem(BLOCK_UNTIL_KEY);
    setUnlocked(true);
  };

  const signOut = async () => {
    sessionStorage.removeItem(UNLOCK_KEY);
    sessionStorage.removeItem(UNLOCK_AT_KEY);
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  };

  return (
    <div className="flex min-h-dvh flex-col bg-secondary">
      <header className="border-b bg-background">
        <div className="mx-auto grid max-w-4xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
          <div className="min-w-0">
            <h1 className="truncate text-base font-extrabold tracking-tight text-foreground">
              정치인따라강남가자 관리자
            </h1>
            <p className="truncate text-xs text-muted-foreground">{user.email}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/"
              search={{}}
              className="rounded-md border bg-background px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
            >
              지도 보기
            </Link>
            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1 rounded-md border bg-background px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
            >
              <LogOut className="size-3.5" />
              로그아웃
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 space-y-4 px-4 py-5">
        {admin.isPending && <p className="text-sm text-muted-foreground">권한을 확인하는 중…</p>}
        {admin.isError && (
          <p className="text-sm text-destructive">권한을 확인하지 못했습니다. 새로고침해 주세요.</p>
        )}
        {admin.data === false && (
          <div className="rounded-xl border bg-card p-5">
            <p className="text-sm font-semibold text-foreground">관리자 권한이 없는 계정입니다</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {user.email} 계정은 데이터를 수정할 수 없습니다. 로그아웃한 뒤 관리자 계정으로 다시
              로그인해 주세요.
            </p>
          </div>
        )}
        {admin.data === true && !unlocked && <PasswordGate onUnlock={unlock} />}
        {admin.data === true && unlocked && (
          <>
            <AdminSupportRequests />
            <RecentPriceUpdate />
            <AnnualAssetUpload />
            <MolitTradeUpload />
            <RegeocodeApartments />
            <CurrentData />
          </>
        )}
      </main>

      <p className="border-t bg-background px-3 py-1.5 text-center text-[10px] leading-tight text-muted-foreground">
        {DISCLAIMER}
      </p>
    </div>
  );
}

function PasswordGate({ onUnlock }: { onUnlock: () => void }) {
  const [password, setPassword] = useState("");
  const [blockMsg, setBlockMsg] = useState<string | null>(null);
  const check = useMutation({
    mutationFn: async (value: string) => {
      const blockUntil = Number(sessionStorage.getItem(BLOCK_UNTIL_KEY) ?? "0");
      if (blockUntil > Date.now()) {
        const remainSec = Math.ceil((blockUntil - Date.now()) / 1000);
        throw new Error(`비밀번호 연속 실패로 잠겼습니다. ${remainSec}초 후 다시 시도하세요.`);
      }
      const { data, error } = await supabase.rpc("verify_admin_password", { _password: value });
      if (error) throw new Error(error.message);
      return data === true;
    },
    onSuccess: (ok) => {
      if (ok) {
        setBlockMsg(null);
        onUnlock();
      } else {
        const fails = Number(sessionStorage.getItem(FAIL_KEY) ?? "0") + 1;
        sessionStorage.setItem(FAIL_KEY, String(fails));
        if (fails >= 5) {
          sessionStorage.setItem(BLOCK_UNTIL_KEY, String(Date.now() + 5 * 60 * 1000));
          sessionStorage.setItem(FAIL_KEY, "0");
          setBlockMsg("비밀번호 5회 연속 실패로 5분간 입력이 차단되었습니다.");
        } else {
          setBlockMsg(`비밀번호가 맞지 않습니다. (${fails}/5회 실패)`);
        }
        setPassword("");
      }
    },
  });
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (password) check.mutate(password);
  };

  return (
    <section className="mx-auto max-w-sm rounded-xl border bg-card p-6 shadow-sm">
      <div className="flex items-center gap-2">
        <Lock className="size-4 shrink-0 text-primary" />
        <h2 className="text-base font-bold text-foreground">관리자 비밀번호</h2>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        비밀번호를 입력해야 파일 업로드와 실거래가 업데이트를 사용할 수 있습니다.
      </p>
      <form onSubmit={onSubmit} className="mt-4 space-y-3">
        <label className="block text-xs font-medium text-foreground" htmlFor="admin-password">
          비밀번호
        </label>
        <input
          id="admin-password"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-hidden focus-visible:ring-3 focus-visible:ring-ring/40"
        />
        {blockMsg && (
          <p role="alert" className="text-sm text-destructive">
            {blockMsg}
          </p>
        )}
        {check.isError && (
          <p role="alert" className="text-sm text-destructive">
            비밀번호를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.
          </p>
        )}
        <button
          type="submit"
          disabled={!password || check.isPending}
          className="w-full rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          {check.isPending ? "확인하는 중…" : "확인"}
        </button>
      </form>
    </section>
  );
}

function RecentPriceUpdate() {
  const queryClient = useQueryClient();
  const runStep = useServerFn(updateRecentPrices);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const update = useMutation({
    mutationFn: async () => {
      const total = { updated: 0, noTrade: 0, unknownAddresses: [] as string[] };
      let cursor = 0;
      for (;;) {
        let step;
        let retries = 0;
        for (;;) {
          step = await runStep({ data: { cursor } });
          if (!step.error) break;
          if ((step.error.includes("429") || step.error.includes("요청제한")) && retries < 5) {
            retries += 1;
            await new Promise((r) => setTimeout(r, 4000 * retries));
            continue;
          }
          throw new Error(step.error);
        }
        total.updated += step.updated;
        total.noTrade += step.noTrade;
        total.unknownAddresses.push(...step.unknownAddresses);
        setProgress({ done: step.nextCursor, total: step.totalDistricts });
        if (step.done || step.nextCursor <= cursor) return total;
        cursor = step.nextCursor;
      }
    },
    onSettled: () => {
      setProgress(null);
      return queryClient.invalidateQueries({ queryKey: datasetQuery.queryKey });
    },
  });

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-foreground">최근 실거래가</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            국토교통부 자료에서 최근 1년 거래를 찾아 저장합니다. 이미 수집된 지역은 마지막 업데이트 이후 기간만 증분 조회해 빠르게 갱신합니다.
          </p>
        </div>
        <button
          type="button"
          disabled={update.isPending}
          onClick={() => update.mutate()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          <RefreshCw className={`size-4 ${update.isPending ? "animate-spin" : ""}`} />
          실거래가 일괄 업데이트
        </button>
      </div>
      {update.isPending && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {progress ? `불러오는 중… (지역 ${progress.done}/${progress.total})` : "불러오는 중…"}
        </p>
      )}
      {update.isError && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {update.error.message}
        </p>
      )}
      {update.isSuccess && (
        <div className="mt-3 space-y-2">
          <p role="status" className="text-sm font-semibold text-foreground">
            {update.data.updated}건의 실거래가를 저장했습니다.
            {update.data.noTrade > 0 && ` 최근 1년 거래가 없는 내역 ${update.data.noTrade}건.`}
          </p>
          {update.data.unknownAddresses.length > 0 && (
            <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              <p className="font-semibold">주소에서 시·군·구를 찾지 못해 건너뛴 아파트</p>
              <ul className="mt-1 space-y-0.5">
                {update.data.unknownAddresses.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}


function MolitTradeUpload() {
  const { data } = useQuery(datasetQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const [summary, setSummary] = useState<TradeImportSummary | null>(null);
  const [parsing, setParsing] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [errMsg, setErrMsg] = useState("");

  const onFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    setSummary(null);
    setSavedCount(null);
    setErrMsg("");
    if (!fileList || fileList.length === 0) return;

    setParsing(true);
    try {
      const files = Array.from(fileList);
      const res = await parseMolitTradeFiles(files, data?.apartments ?? []);
      setSummary(res);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "실거래가 파일을 읽지 못했습니다.");
    } finally {
      setParsing(false);
    }
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!summary || summary.matchedRows.length === 0) return 0;
      return saveMolitTrades(summary.matchedRows, (done, total) => setProgress({ done, total }));
    },
    onSuccess: (count) => {
      setSavedCount(count);
      setSummary(null);
      setProgress(null);
      if (inputRef.current) inputRef.current.value = "";
    },
    onSettled: () => setProgress(null),
  });

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="min-w-0">
        <h2 className="text-base font-bold text-foreground">20년 실거래가 CSV 일괄 적재</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          국토교통부 실거래가 공개시스템(rt.molit.go.kr)에서 내려받은 아파트 매매 CSV·Excel 파일을
          여러 개 한꺼번에 선택하면, 우리 DB에 등록된 국회의원 보유 단지와 일치하는 거래만 자동 필터링해
          저장합니다.
        </p>
      </div>

      <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-input bg-background px-4 py-5 text-sm font-semibold text-foreground transition-colors hover:border-primary hover:bg-accent">
        <Upload className="size-4 text-primary" />
        <span>국토부 실거래가 CSV/Excel 파일 선택 (다중 선택 가능)</span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={onFiles}
          className="sr-only"
        />
      </label>

      {parsing && (
        <p className="mt-3 text-xs text-muted-foreground">
          실거래가 파일에서 의원 보유 단지 거래를 추출하는 중…
        </p>
      )}
      {errMsg && <p className="mt-3 text-xs text-destructive">{errMsg}</p>}

      {summary && (
        <div className="mt-3 space-y-2.5 rounded-lg bg-muted/60 p-3 text-xs">
          <p className="text-foreground">
            전체 읽은 거래 <span className="font-bold">{summary.totalRowsRead.toLocaleString()}건</span> 중{" "}
            <span className="font-bold text-primary">
              {summary.matchedApartmentsCount}개 단지 · {summary.matchedRows.length.toLocaleString()}건
            </span>
            이 매칭되었습니다.
          </p>
          <button
            type="button"
            disabled={summary.matchedRows.length === 0 || save.isPending}
            onClick={() => save.mutate()}
            className="rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            {save.isPending
              ? progress
                ? `DB 저장 중… (${progress.done.toLocaleString()}/${progress.total.toLocaleString()}건)`
                : "DB 저장 중…"
              : `${summary.matchedRows.length.toLocaleString()}건 실거래가 DB 적재`}
          </button>
        </div>
      )}

      {save.isError && (
        <p className="mt-2 text-xs text-destructive">
          {save.error instanceof Error ? save.error.message : "저장 중 오류가 발생했습니다."}
        </p>
      )}
      {savedCount !== null && (
        <p role="status" className="mt-3 text-sm font-semibold text-foreground">
          {savedCount.toLocaleString()}건의 실거래가 이력을 DB에 적재했습니다.
        </p>
      )}
    </section>
  );
}

function RegeocodeApartments() {
  const queryClient = useQueryClient();
  const { data } = useQuery(datasetQuery);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const regeocode = useMutation({
    mutationFn: async () => {
      const apartments = data?.apartments ?? [];
      let updated = 0;
      let unchanged = 0;
      let failed = 0;
      for (let i = 0; i < apartments.length; i++) {
        const apt = apartments[i]!;
        setProgress({ done: i + 1, total: apartments.length });
        const resolved = await resolveApartmentFromAddress(apt.address, apt.name).catch(() => null);
        if (!resolved) {
          failed += 1;
          continue;
        }
        const newName =
          resolved.name && isGenericApartmentName(apt.name) ? resolved.name : apt.name;
        const same =
          newName === apt.name &&
          Math.abs(apt.lat - resolved.lat) < 1e-6 &&
          Math.abs(apt.lng - resolved.lng) < 1e-6;
        if (same) {
          unchanged += 1;
          continue;
        }
        const { error } = await supabase
          .from("apartments")
          .update({ name: newName, lat: resolved.lat, lng: resolved.lng })
          .eq("id", apt.id);
        if (error) throw new Error(error.message);
        updated += 1;
      }
      return { updated, unchanged, failed };
    },
    onSettled: () => {
      setProgress(null);
      return queryClient.invalidateQueries({ queryKey: datasetQuery.queryKey });
    },
  });

  const count = data?.apartments.length ?? 0;

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-foreground">아파트 단지 좌표 재검색</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            법정동까지만 적힌 주소 때문에 같은 동 아파트가 한곳에 겹쳐 보일 때, 단지명을 함께 검색해 실제
            아파트 위치로 좌표를 다시 맞춥니다.
          </p>
        </div>
        <button
          type="button"
          disabled={regeocode.isPending || count === 0}
          onClick={() => regeocode.mutate()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border bg-background px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-50"
        >
          <MapPin className={`size-4 text-primary ${regeocode.isPending ? "animate-bounce" : ""}`} />
          단지 좌표 재검색
        </button>
      </div>
      {regeocode.isPending && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {progress
            ? `단지 위치 찾는 중… (${progress.done}/${progress.total})`
            : "단지 위치 찾는 중…"}
        </p>
      )}
      {regeocode.isError && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {regeocode.error.message}
        </p>
      )}
      {regeocode.isSuccess && (
        <p role="status" className="mt-3 text-sm font-semibold text-foreground">
          {regeocode.data.updated}개 단지의 좌표를 실제 위치로 이동했습니다.
          {regeocode.data.unchanged > 0 && ` (변동 없음 ${regeocode.data.unchanged}개)`}
          {regeocode.data.failed > 0 && ` (검색 실패 ${regeocode.data.failed}개)`}
        </p>
      )}
    </section>
  );
}

function CurrentData() {
  const queryClient = useQueryClient();
  const { data, isPending } = useQuery(datasetQuery);
  const rows = data ? allHoldings(data) : [];

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("holdings").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: datasetQuery.queryKey }),
  });

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-foreground">저장된 내역 {data ? `${rows.length}건` : ""}</h2>
      </div>
      {isPending && <p className="mt-2 text-sm text-muted-foreground">불러오는 중…</p>}
      {remove.isError && (
        <p className="mt-2 text-sm text-destructive">
          {remove.error?.message || "삭제하지 못했습니다."}
        </p>
      )}
      {data && rows.length === 0 && (
        <p className="mt-2 text-sm text-muted-foreground">아직 저장된 내역이 없습니다.</p>
      )}
      {rows.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-md border">
          <table className="w-full min-w-[820px] whitespace-nowrap text-left text-xs">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                {["의원", "아파트", "면적", "소유형태", "상태", "신고가액", "최근 실거래가", "기준일", ""].map((h, i) => (
                  <th key={i} className="px-2 py-1.5 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((h) => (
                <tr key={h.id} className="border-t">
                  <td className="px-2 py-2">
                    <span className="font-semibold text-foreground">{h.member.name}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {h.member.party} · {formatTerms(h.member.terms)}
                    </span>
                  </td>
                  <td className="px-2 py-2">
                    <span className="block text-foreground">{h.apartment.name}</span>
                    <span className="block text-muted-foreground">{h.apartment.address}</span>
                  </td>
                  <td className="px-2 py-2">{h.area}㎡</td>
                  <td className="px-2 py-2">{h.ownership}</td>
                  <td className="px-2 py-2">
                    <StatusBadge status={h.status} />
                  </td>
                  <td className="px-2 py-2 font-semibold text-primary">{formatPrice(h.price)}</td>
                  <td className="px-2 py-2">
                    {h.recentPrice !== null ? (
                      <>
                        <span className="block font-semibold text-foreground">{formatManwon(h.recentPrice)}</span>
                        <span className="block text-muted-foreground">{h.recentDealDate}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </td>
                  <td className="px-2 py-2">{h.date}</td>
                  <td className="px-2 py-2 text-right">
                    <button
                      type="button"
                      aria-label={`${h.member.name} ${h.apartment.name} ${h.date} 내역 삭제`}
                      disabled={remove.isPending}
                      onClick={() => {
                        if (window.confirm(`${h.member.name} · ${h.apartment.name} (${h.date}) 내역을 삭제할까요?`)) {
                          remove.mutate(h.id);
                        }
                      }}
                      className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}