import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import {
  importAnnualAssetExcel,
  type AnnualAssetImportResult,
} from "@/lib/annual-asset.functions";

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const base64 = result.includes(",") ? (result.split(",")[1] ?? "") : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error("파일을 읽는 중 오류가 발생했습니다."));
    reader.readAsDataURL(file);
  });
}

export function AnnualAssetUpload() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const runImport = useServerFn(importAnnualAssetExcel);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [reportDate, setReportDate] = useState<string>(() => `${new Date().getFullYear()}-03-26`);
  const [dryRun, setDryRun] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnnualAssetImportResult | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setError(null);
    setResult(null);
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

  const handleSubmit = async () => {
    if (!selectedFile) {
      setError("먼저 국회고위공직자 정기재산신고 파일을 선택해 주세요.");
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const fileBase64 = await fileToBase64(selectedFile);
      const res = await runImport({
        data: {
          fileName: selectedFile.name,
          fileBase64,
          reportDate,
          dryRun,
        },
      });
      if (res.error) setError(res.error);
      else setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "업로드 처리 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <h3 className="flex items-center gap-1.5 text-sm font-bold text-foreground">
        <FileSpreadsheet className="size-4 text-primary" />
        <span>정기재산신고 엑셀/CSV 자동 반영</span>
      </h3>
      <p className="mt-0.5 text-[11px] text-muted-foreground">
        국회고위공직자 정기재산신고 파일을 업로드하면 전직·현직 의원과 자산 보유내역이 자동으로
        반영됩니다.
      </p>

      <div className="mt-3 space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-foreground">신고 기준일</span>
          <input
            type="date"
            value={reportDate}
            onChange={(e) => setReportDate(e.target.value)}
            className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs"
          />
        </label>

        <div>
          <span className="mb-1 block text-xs font-semibold text-foreground">
            엑셀/CSV 파일 선택
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-primary/50 bg-primary/5 px-3 py-4 text-xs font-semibold text-primary hover:bg-primary/10"
          >
            <Upload className="size-4" />
            <span>{selectedFile ? selectedFile.name : "여기를 눌러 엑셀/CSV 파일 선택"}</span>
          </button>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={dryRun}
            onChange={(e) => setDryRun(e.target.checked)}
            className="size-4 rounded border-border"
          />
          <span>
            <strong>사전 검증 모드 (Dry Run)</strong> — DB 반영 전 파싱·매칭 결과만 먼저 확인
          </span>
        </label>

        <button
          type="button"
          onClick={handleSubmit}
          disabled={loading || !selectedFile}
          className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              <span>처리 중…</span>
            </>
          ) : (
            <span>{dryRun ? "사전 검증(미리보기) 실행" : "DB 자동 반영 실행"}</span>
          )}
        </button>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {result && (
          <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            <div className="flex items-center gap-1.5 font-bold">
              <CheckCircle2 className="size-4" />
              <span>{result.dryRun ? "사전 검증 완료" : "DB 자동 반영 완료"}</span>
            </div>
            <p>
              전체 {result.totalRows}건 중 {result.parsedRows}건 파싱 (제외 {result.skippedRows}건) ·
              의원 기존 {result.matchedMembers}명 / 신규 {result.newMembers}명 · 아파트 기존{" "}
              {result.matchedApartments}곳 / 신규 {result.newApartments}곳
              {!result.dryRun && ` · 보유내역 ${result.upsertedHoldings}건 반영`}
            </p>
            {result.preview.length > 0 && (
              <div className="overflow-x-auto rounded border border-emerald-200 bg-white">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-emerald-100/60">
                    <tr>
                      <th className="px-2 py-1">의원명</th>
                      <th className="px-2 py-1">정당</th>
                      <th className="px-2 py-1">아파트명</th>
                      <th className="px-2 py-1">면적</th>
                      <th className="px-2 py-1">상태</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-100">
                    {result.preview.map((row, idx) => (
                      <tr key={`${row.memberName}-${row.aptName}-${idx}`}>
                        <td className="whitespace-nowrap px-2 py-1">{row.memberName}</td>
                        <td className="whitespace-nowrap px-2 py-1">{row.party || "-"}</td>
                        <td className="max-w-[140px] truncate px-2 py-1">{row.aptName}</td>
                        <td className="whitespace-nowrap px-2 py-1">{row.area || "-"}</td>
                        <td className="whitespace-nowrap px-2 py-1">{row.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
