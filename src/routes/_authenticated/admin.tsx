import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Download, Lock, LogOut, MapPin, RefreshCw, Trash2, Upload } from "lucide-react";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { geocodeAddress, isGenericApartmentName, resolveApartmentFromAddress } from "@/components/KakaoMap";
import { StatusBadge } from "@/components/StatusBadge";
import { DISCLAIMER } from "@/data/holdings";
import { supabase } from "@/integrations/supabase/client";
import { AnnualAssetUpload } from "@/components/AnnualAssetUpload";
import {
  CSV_COLUMNS,
  CSV_TEMPLATE,
  decodeCsv,
  parseImport,
  parseImportTable,
  type ImportError,
  type ImportParseResult,
} from "@/lib/csv-import";
import { allHoldings, formatManwon, formatPrice, formatTerms } from "@/lib/holdings";
import { isExcelFile, isLegacyExcelFile, readExcelTable } from "@/lib/excel-import";
import { datasetQuery } from "@/lib/holdings-data";
import { planImport, saveImport } from "@/lib/import-holdings";
import { updateRecentPrices } from "@/lib/real-price.functions";
import { parseMolitTradeFiles, saveMolitTrades, type TradeImportSummary } from "@/lib/trade-import";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "관리자 | 정치인따라강남가자" },
      <AnnualAssetUpload />
      { name: "description", content: "국회의원 아파트 데이터를 CSV·Excel로 추가·수정하는 관리자 페이지" },
      { name: "robots", content: "noindex" },
    
    ],
  }),
  component: AdminPage,
});

const UNLOCK_KEY = "admin-unlocked";

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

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
  const [unlocked, setUnlocked] = useState(() => sessionStorage.getItem(UNLOCK_KEY) === user.id);
  const unlock = () => {
    sessionStorage.setItem(UNLOCK_KEY, user.id);
    setUnlocked(true);
  };

  const signOut = async () => {
    sessionStorage.removeItem(UNLOCK_KEY);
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
            <RecentPriceUpdate />
            <MolitTradeUpload />
            <RegeocodeApartments />
            <CsvUpload />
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
  const check = useMutation({
    mutationFn: async (value: string) => {
      const { data, error } = await supabase.rpc("verify_admin_password", { _password: value });
      if (error) throw new Error(error.message);
      return data === true;
    },
    onSuccess: (ok) => {
      if (ok) onUnlock();
      else setPassword("");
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
        {check.isSuccess && check.data === false && (
          <p role="alert" className="text-sm text-destructive">
            비밀번호가 맞지 않습니다.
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

function CsvUpload() {
  const queryClient = useQueryClient();
  const { data } = useQuery(datasetQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState<ImportParseResult | null>(null);
  const [done, setDone] = useState<{ saved: number; errors: ImportError[] } | null>(null);
  const [fileError, setFileError] = useState("");
  const [geo, setGeo] = useState<{ done: number; total: number } | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      if (!parsed) return { saved: 0, errors: [] };
      const plan = await planImport(
        parsed.rows,
        data?.apartments ?? [],
        geocodeAddress,
        (d, total) => setGeo({ done: d, total }),
        data?.members ?? [],
      );
      setGeo(null);
      const saved = plan.rows.length > 0 ? await saveImport(plan) : 0;
      return { saved, errors: plan.errors };
    },
    onSuccess: async (result) => {
      setDone(result);
      setParsed(null);
      setFileName("");
      if (inputRef.current) inputRef.current.value = "";
      await queryClient.invalidateQueries({ queryKey: datasetQuery.queryKey });
    },
    onSettled: () => setGeo(null),
  });
  const noCoords = parsed ? parsed.rows.filter((r) => r.lat === null || r.lng === null).length : 0;

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setDone(null);
    save.reset();
    setFileError("");
    setParsed(null);
    if (!file) {
      setFileName("");
      return;
    }
    setFileName(file.name);
    if (isLegacyExcelFile(file.name)) {
      setFileError("예전 Excel 형식(.xls)은 읽을 수 없습니다. Excel에서 .xlsx로 다시 저장해 올려 주세요.");
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      setParsed(
        isExcelFile(file.name) ? parseImportTable(await readExcelTable(buffer)) : parseImport(decodeCsv(buffer)),
      );
    } catch {
      setFileError("파일을 읽지 못했습니다. CSV 또는 Excel(.xlsx) 파일인지 확인해 주세요.");
    }
  };

  const downloadTemplate = () =>
    downloadBlob(new Blob(["\uFEFF" + CSV_TEMPLATE], { type: "text/csv;charset=utf-8" }), "국회의원_아파트_양식.csv");

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-foreground">CSV·Excel로 추가·수정</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            한 줄에 보유·매도 내역 1건을 적습니다. 의원명·아파트명·주소·기준일이 이미 있는 내역과 같으면
            새 값으로 수정되고, 없으면 추가됩니다.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadTemplate}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border bg-background px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
        >
          <Download className="size-3.5" />
          양식 받기
        </button>
      </div>

      <p className="mt-3 break-keep rounded-md bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
        첫 줄 열 이름: <span className="font-medium text-foreground">{CSV_COLUMNS.join(", ")}</span>
        <br />
        신고가액은 억 단위(예: 24, 18.5억), 대수가 여러 개면 "21,22"처럼 따옴표로 묶어 주세요. 위도·경도를
        비우면 주소로 위치를 자동으로 찾습니다. Excel 파일(.xlsx)은 첫 번째 시트를 읽으며, 여러 대수는
        21대,22대처럼 적어 주세요.
      </p>

      <label className="mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-input bg-background px-4 py-6 text-sm font-semibold text-foreground transition-colors hover:border-primary hover:bg-accent">
        <Upload className="size-4 text-primary" />
        <span className="truncate">{fileName || "CSV 또는 Excel 파일 선택"}</span>
        <input ref={inputRef} type="file" accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} className="sr-only" />
      </label>

      {fileError && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {fileError}
        </p>
      )}
      {parsed && (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-foreground">
            저장할 수 있는 내역 <span className="font-bold text-primary">{parsed.rows.length}건</span>
            {parsed.errors.length > 0 && (
              <>
                , 문제가 있어 제외되는 줄{" "}
                <span className="font-bold text-destructive">{parsed.errors.length}건</span>
              </>
            )}
          </p>
          <ErrorList errors={parsed.errors} />
          {noCoords > 0 && (
            <p className="text-xs text-muted-foreground">
              위도·경도가 비어 있는 {noCoords}건은 저장할 때 주소로 위치를 자동으로 찾습니다.
            </p>
          )}
          {parsed.rows.length > 0 && (
            <div className="max-h-64 overflow-auto rounded-md border">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="sticky top-0 bg-muted text-muted-foreground">
                  <tr>
                    {["줄", "의원", "아파트", "면적", "소유형태", "상태", "신고가액", "기준일"].map((h) => (
                      <th key={h} className="px-2 py-1.5 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parsed.rows.map((r) => (
                    <tr key={r.line} className="border-t">
                      <td className="px-2 py-1.5 text-muted-foreground">{r.line}</td>
                      <td className="px-2 py-1.5">
                        {r.memberName} · {r.party} · {formatTerms(r.terms)}
                      </td>
                      <td className="px-2 py-1.5">{r.apartmentName}</td>
                      <td className="px-2 py-1.5">{r.area}㎡</td>
                      <td className="px-2 py-1.5">{r.ownership}</td>
                      <td className="px-2 py-1.5">{r.status}</td>
                      <td className="px-2 py-1.5 font-semibold">{formatPrice(r.price)}</td>
                      <td className="px-2 py-1.5">{r.date}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button
            type="button"
            disabled={parsed.rows.length === 0 || save.isPending}
            onClick={() => save.mutate()}
            className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
          >
            {save.isPending ? (geo ? "위치 찾는 중…" : "저장하는 중…") : `${parsed.rows.length}건 저장`}
          </button>
          {save.isPending && (
            <div role="status" className="space-y-1.5">
              <p className="text-xs text-muted-foreground">
                {geo
                  ? `주소로 위도·경도를 찾는 중… (${geo.done}/${geo.total}줄)`
                  : "위치를 모두 확인했습니다. 저장하는 중…"}
              </p>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-200"
                  style={{ width: `${geo ? Math.round((geo.done / Math.max(geo.total, 1)) * 100) : 100}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {save.isError && (
        <p className="mt-3 text-sm text-destructive">
          저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.
        </p>
      )}
      {done && (
        <div className="mt-4 space-y-2">
          <p role="status" className="text-sm font-semibold text-foreground">
            {done.saved}건을 저장했습니다.
          </p>
          {done.errors.length > 0 && (
            <p className="text-sm text-destructive">
              주소로 위치를 찾지 못해 저장하지 않은 줄 {done.errors.length}건
            </p>
          )}
          <ErrorList errors={done.errors} />
        </div>
      )}
    </section>
  );
}

function ErrorList({ errors }: { errors: ImportError[] }) {
  if (errors.length === 0) return null;
  return (
    <ul className="max-h-40 space-y-1 overflow-auto rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
      {errors.map((e, i) => (
        <li key={`${e.line}-${i}`}>
          {e.line}번째 줄: {e.message}
        </li>
      ))}
    </ul>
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

  const removeAll = useMutation({
    mutationFn: async () => {
      // 보유·매도 내역, 아파트, 의원 테이블을 순서대로 전체 삭제합니다.
      const { error: hErr } = await supabase
        .from("holdings")
        .delete()
        .neq("id", "00000000-0000-0000-0000-000000000000");
      if (hErr) throw new Error(hErr.message);

      const { error: aErr } = await supabase
        .from("apartments")
        .delete()
        .neq("id", "00000000-0000-0000-0000-000000000000");
      if (aErr) throw new Error(aErr.message);

      const { error: mErr } = await supabase
        .from("members")
        .delete()
        .neq("id", "00000000-0000-0000-0000-000000000000");
      if (mErr) throw new Error(mErr.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: datasetQuery.queryKey }),
  });

  const handleDeleteAll = () => {
    if (rows.length === 0) return;
    const ok = window.confirm(
      `저장된 내역 ${rows.length}건과 연결된 의원·아파트 데이터를 모두 삭제할까요?\n삭제된 데이터는 복구할 수 없습니다.`,
    );
    if (!ok) return;
    const typed = window.prompt('전체 삭제를 진행하려면 "전체삭제"를 입력해 주세요.');
    if (typed?.trim() !== "전체삭제") {
      if (typed !== null) window.alert('입력 문구가 일치하지 않아 취소되었습니다.');
      return;
    }
    removeAll.mutate();
  };

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-foreground">저장된 내역 {data ? `${rows.length}건` : ""}</h2>
        {rows.length > 0 && (
          <button
            type="button"
            disabled={removeAll.isPending || remove.isPending}
            onClick={handleDeleteAll}
            className="inline-flex items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive transition-colors hover:bg-destructive hover:text-destructive-foreground disabled:opacity-50"
          >
            <Trash2 className="size-3.5" />
            {removeAll.isPending ? "전체 삭제 중…" : "전체 삭제"}
          </button>
        )}
      </div>
      {isPending && <p className="mt-2 text-sm text-muted-foreground">불러오는 중…</p>}
      {(remove.isError || removeAll.isError) && (
        <p className="mt-2 text-sm text-destructive">
          {removeAll.error?.message || remove.error?.message || "삭제하지 못했습니다."}
        </p>
      )}
      {removeAll.isSuccess && (
        <p role="status" className="mt-2 text-sm font-semibold text-foreground">
          저장된 모든 내역을 삭제했습니다.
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
