import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, CheckCircle2, FileSpreadsheet, History, Loader2, Rocket, RotateCcw, Upload } from "lucide-react";
import { useRef, useState } from "react";
import {
  listAnnualAssetReleases,
  publishAnnualAssetRelease,
  rollbackAnnualAssetRelease,
  stageAnnualAssetExcel,
  type StageResult,
} from "@/lib/annual-asset.functions";
import { datasetQuery } from "@/lib/holdings-data";

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.includes(",") ? (result.split(",")[1] ?? "") : result);
    };
    reader.onerror = () => reject(new Error("파일을 읽는 중 오류가 발생했습니다."));
    reader.readAsDataURL(file);
  });
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  staging: { label: "검증 대기", cls: "bg-amber-100 text-amber-800 border-amber-200" },
  published: { label: "라이브 배포됨", cls: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  archived: { label: "이전 버전", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  discarded: { label: "폐기됨", cls: "bg-rose-100 text-rose-700 border-rose-200" },
};

export function AnnualAssetUpload() {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const runStage = useServerFn(stageAnnualAssetExcel);
  const runPublish = useServerFn(publishAnnualAssetRelease);
  const runRollback = useServerFn(rollbackAnnualAssetRelease);
  const fetchReleases = useServerFn(listAnnualAssetReleases);

  const releasesQuery = useQuery({
    queryKey: ["annual-asset-releases"],
    queryFn: () => fetchReleases(),
  });

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [reportDate, setReportDate] = useState<string>(() => `${new Date().getFullYear()}-03-26`);
  const [versionLabel, setVersionLabel] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [staged, setStaged] = useState<StageResult | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setError(null);
    setNotice(null);
    setStaged(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".xls") && !lower.endsWith(".csv")) {
      setError("엑셀(.xlsx, .xls) 또는 CSV(.csv) 파일만 업로드할 수 있습니다.");
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const handleStage = async () => {
    if (!selectedFile) return;
    setBusy("stage");
    setError(null);
    setNotice(null);
    try {
      const fileBase64 = await fileToBase64(selectedFile);
      const res = await runStage({
        data: { fileName: selectedFile.name, fileBase64, reportDate, versionLabel: versionLabel || undefined },
      });
      if (res.error) setError(res.error);
      else {
        setStaged(res);
        setNotice(`임시 반영(스테이징) 완료 · 정상 ${res.validRows}건 / 오류 ${res.errorRows}건. 아직 사용자 화면에는 반영되지 않았습니다.`);
        await releasesQuery.refetch();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "임시 반영 중 오류가 발생했습니다.");
    } finally {
      setBusy(null);
    }
  };

  const handlePublish = async (releaseId: string, errorRows: number) => {
    const msg = errorRows > 0
      ? `오류가 ${errorRows}건 있습니다. 정상 데이터만 사용자 라이브 화면에 배포할까요? (배포 직전 자동 백업됩니다)`
      : "검증이 끝난 데이터를 사용자 라이브 화면에 최종 배포할까요? (배포 직전 자동 백업됩니다)";
    if (!window.confirm(msg)) return;
    setBusy(`pub-${releaseId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await runPublish({ data: { releaseId } });
      if (res.error) setError(res.error);
      else {
        setStaged(null);
        setSelectedFile(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
        setNotice(`라이브 배포 완료 · 보유내역 ${res.upsertedHoldings}건 반영 (신규 의원 ${res.newMembers}명, 신규 아파트 ${res.newApartments}곳). 자동 백업이 저장되었습니다.`);
        await Promise.all([
          releasesQuery.refetch(),
          queryClient.invalidateQueries({ queryKey: datasetQuery.queryKey }),
        ]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "배포 중 오류가 발생했습니다.");
    } finally {
      setBusy(null);
    }
  };

  const handleRollback = async (releaseId: string, label: string) => {
    if (!window.confirm(`"${label}" 배포 직전의 백업 상태로 사용자 화면을 되돌릴까요?`)) return;
    setBusy(`rb-${releaseId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await runRollback({ data: { releaseId } });
      if (res.error) setError(res.error);
      else {
        setNotice(`롤백 완료 · 이전 보유내역 ${res.restoredCount}건으로 복원되었습니다.`);
        await Promise.all([
          releasesQuery.refetch(),
          queryClient.invalidateQueries({ queryKey: datasetQuery.queryKey }),
        ]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "롤백 중 오류가 발생했습니다.");
    } finally {
      setBusy(null);
    }
  };

  const releases = releasesQuery.data?.releases ?? [];

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <h2 className="flex items-center gap-1.5 text-base font-bold text-foreground">
        <FileSpreadsheet className="size-4 text-primary" />
        <span>정기재산신고 안전 배포 (임시 반영 → 검증 → 최종 배포 / 롤백)</span>
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        1단계에서 <strong>임시 반영(스테이징)</strong>하면 사용자 화면은 바뀌지 않습니다. 오류 건수가 없는지 확인한 뒤 2단계 <strong>최종 배포</strong>를 눌러야 실제 서비스에 반영되며, 배포 직전 데이터가 자동 백업되어 언제든 <strong>롤백</strong>할 수 있습니다.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold">신고 기준일</span>
          <input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold">버전 이름 (선택)</span>
          <input type="text" placeholder="예: 2027년 3월 정기재산공개" value={versionLabel} onChange={(e) => setVersionLabel(e.target.value)} className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs" />
        </label>
      </div>

      <div className="mt-3 space-y-3">
        <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleFileChange} className="hidden" />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-primary/50 bg-primary/5 px-3 py-4 text-xs font-semibold text-primary hover:bg-primary/10"
        >
          <Upload className="size-4" />
          <span>{selectedFile ? selectedFile.name : "국회고위공직자 정기재산신고 엑셀/CSV 선택"}</span>
        </button>

        <button
          type="button"
          onClick={handleStage}
          disabled={!!busy || !selectedFile}
          className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {busy === "stage" ? <><Loader2 className="size-4 animate-spin" /><span>임시 반영(검증) 중…</span></> : <span>1단계: 임시 반영 및 오류 검증 실행</span>}
        </button>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {staged && staged.releaseId && (
          <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-amber-900">
                검증 결과: 전체 {staged.totalRows}건 · 정상 {staged.validRows}건 · 오류 {staged.errorRows}건
              </p>
              <button
                type="button"
                disabled={!!busy}
                onClick={() => handlePublish(staged.releaseId!, staged.errorRows)}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy === `pub-${staged.releaseId}` ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
                <span>2단계: 사용자 화면으로 최종 배포</span>
              </button>
            </div>
            {staged.preview.length > 0 && (
              <div className="overflow-x-auto rounded border bg-white">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-muted">
                    <tr>
                      <th className="px-2 py-1">행</th>
                      <th className="px-2 py-1">의원명</th>
                      <th className="px-2 py-1">아파트명</th>
                      <th className="px-2 py-1">상태</th>
                      <th className="px-2 py-1">검증</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {staged.preview.map((r) => (
                      <tr key={r.rowNo} className={r.errorMsg ? "bg-rose-50 text-rose-700" : ""}>
                        <td className="px-2 py-1">{r.rowNo}</td>
                        <td className="whitespace-nowrap px-2 py-1">{r.memberName}</td>
                        <td className="max-w-[160px] truncate px-2 py-1">{r.aptName}</td>
                        <td className="whitespace-nowrap px-2 py-1">{r.status}</td>
                        <td className="px-2 py-1">{r.errorMsg ?? "정상"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 릴리즈 이력 & 1클릭 롤백 */}
      <div className="mt-5 border-t pt-4">
        <h3 className="flex items-center gap-1.5 text-xs font-bold text-foreground">
          <History className="size-3.5 text-muted-foreground" />
          <span>배포 이력 및 롤백</span>
        </h3>
        {releases.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">아직 임시 반영/배포 이력이 없습니다.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {releases.map((rel) => {
              const badge = STATUS_BADGE[rel.status] ?? STATUS_BADGE.archived!;
              return (
                <li key={rel.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <span className={`mr-2 inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="font-semibold text-foreground">{rel.version_label}</span>
                    <span className="ml-2 text-muted-foreground">
                      (정상 {rel.valid_rows} / 오류 {rel.error_rows})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {rel.status === "staging" && (
                      <button
                        type="button"
                        disabled={!!busy}
                        onClick={() => handlePublish(rel.id, rel.error_rows)}
                        className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Rocket className="size-3" />
                        <span>최종 배포</span>
                      </button>
                    )}
                    {rel.status === "published" && (
                      <button
                        type="button"
                        disabled={!!busy}
                        onClick={() => handleRollback(rel.id, rel.version_label)}
                        className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        <RotateCcw className="size-3" />
                        <span>배포 전으로 롤백</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
