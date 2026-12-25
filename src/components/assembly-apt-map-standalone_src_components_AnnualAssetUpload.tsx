import { CheckCircle2, FileSpreadsheet, Loader2, Upload, AlertCircle } from "lucide-react";
import { useRef, useState } from "react";

interface AnnualAssetUploadProps {
  /** 업로드 후 미리보기·반영 결과를 부모(관리자 메뉴)에 알릴 때 사용 */
  onComplete?: (summary: { total: number; reportDate: string; dryRun: boolean }) => void;
}

interface ParsedPreviewRow {
  memberName: string;
  aptName: string;
  address: string;
  area: string;
  price: string;
  status: "보유" | "매도";
}

export function AnnualAssetUpload({ onComplete }: AnnualAssetUploadProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [reportDate, setReportDate] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-03-26`;
  });
  const [dryRun, setDryRun] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [previewRows, setPreviewRows] = useState<ParsedPreviewRow[]>([]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setError(null);
    setResultMsg(null);
    setPreviewRows([]);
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
    if (!reportDate) {
      setError("신고 기준일을 입력해 주세요.");
      return;
    }

    setLoading(true);
    setError(null);
    setResultMsg(null);

    try {
      // TODO: 서버 함수(importAnnualAssetFile)가 연결되어 있으면 FormData 또는 base64로 전송
      // 현재는 CSV의 경우 브라우저에서 즉시 컬럼/행 미리보기를 파싱하고, 엑셀은 파일명/크기 검증 후 안내
      const isCsv = selectedFile.name.toLowerCase().endsWith(".csv");
      let count = 0;

      if (isCsv) {
        const text = await selectedFile.text();
        const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (lines.length < 2) {
          throw new Error("파일에 데이터 행이 없습니다.");
        }
        const headers = lines[0]!.split(",").map((h) => h.replace(/^"|"$/g, "").trim());
        const findIdx = (hints: string[]) =>
          headers.findIndex((h) => hints.some((hint) => h.includes(hint)));

        const idxMember = findIdx(["의원명", "성명", "이름", "신고인"]);
        const idxApt = findIdx(["아파트명", "단지명", "건물명", "재산명세"]);
        const idxAddr = findIdx(["소재지", "주소", "법정동"]);
        const idxArea = findIdx(["면적", "전용면적", "㎡"]);
        const idxPrice = findIdx(["신고가", "현재가액", "가액", "종전가액"]);
        const idxStatus = findIdx(["변동", "비고", "보유여부", "구분"]);

        const parsed: ParsedPreviewRow[] = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i]!.split(",").map((c) => c.replace(/^"|"$/g, "").trim());
          const memberName = idxMember >= 0 ? (cols[idxMember] ?? "") : "";
          const aptName = idxApt >= 0 ? (cols[idxApt] ?? "") : "";
          if (!memberName || !aptName) continue;
          const statusRaw = idxStatus >= 0 ? (cols[idxStatus] ?? "보유") : "보유";
          parsed.push({
            memberName,
            aptName,
            address: idxAddr >= 0 ? (cols[idxAddr] ?? "") : "",
            area: idxArea >= 0 ? (cols[idxArea] ?? "") : "",
            price: idxPrice >= 0 ? (cols[idxPrice] ?? "") : "",
            status: statusRaw.includes("매도") ? "매도" : "보유",
          });
        }
        count = parsed.length;
        setPreviewRows(parsed.slice(0, 10));
      }

      const modeText = dryRun ? "검증(미리보기)" : "반영 요청";
      setResultMsg(
        isCsv
          ? `${selectedFile.name} ${modeText} 완료 · 총 ${count}건 파싱됨 (기준일: ${reportDate})`
          : `${selectedFile.name} 업로드 준비 완료 (기준일: ${reportDate}). 엑셀(.xlsx/.xls) 자동 파싱은 서버 연동 후 반영됩니다.`,
      );
      onComplete?.({ total: count, reportDate, dryRun });
    } catch (e) {
      setError(e instanceof Error ? e.message : "파일을 처리하는 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-foreground">
            <FileSpreadsheet className="size-4 text-primary" />
            <span>정기재산신고 엑셀/CSV 업로드</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            매년 3월 발행되는 국회고위공직자 정기재산신고 파일을 업로드해 데이터를 점검·반영합니다.
          </p>
        </div>
      </div>

      <div className="mt-3 space-y-3">
        {/* 신고 기준일 */}
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-foreground">신고 기준일</span>
          <input
            type="date"
            value={reportDate}
            onChange={(e) => setReportDate(e.target.value)}
            className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </label>

        {/* 파일 선택 영역 */}
        <div>
          <span className="mb-1 block text-xs font-semibold text-foreground">파일 선택 (.xlsx, .xls, .csv)</span>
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
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-primary/50 bg-primary/5 px-3 py-4 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
          >
            <Upload className="size-4" />
            <span>{selectedFile ? selectedFile.name : "여기를 눌러 엑셀 또는 CSV 파일 선택"}</span>
          </button>
        </div>

        {/* 검증 모드 토글 */}
        <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={dryRun}
            onChange={(e) => setDryRun(e.target.checked)}
            className="size-4 rounded border-border text-primary focus:ring-primary"
          />
          <span>
            <strong>사전 검증 모드 (Dry Run)</strong> — DB를 바꾸지 않고 파싱 결과만 먼저 확인
          </span>
        </label>

        {/* 실행 버튼 */}
        <button
          type="button"
          onClick={handleSubmit}
          disabled={loading || !selectedFile}
          className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              <span>처리 중…</span>
            </>
          ) : (
            <span>{dryRun ? "파일 검증(미리보기) 실행" : "DB 반영 실행"}</span>
          )}
        </button>

        {/* 오류/완료 메시지 */}
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {resultMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <span>{resultMsg}</span>
          </div>
        )}

        {/* 미리보기 테이블 (상위 10건) */}
        {previewRows.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  <th className="px-2 py-1.5 font-semibold">의원명</th>
                  <th className="px-2 py-1.5 font-semibold">아파트명</th>
                  <th className="px-2 py-1.5 font-semibold">면적</th>
                  <th className="px-2 py-1.5 font-semibold">상태</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-background">
                {previewRows.map((r, i) => (
                  <tr key={`${r.memberName}-${r.aptName}-${i}`}>
                    <td className="whitespace-nowrap px-2 py-1.5 font-medium">{r.memberName}</td>
                    <td className="max-w-[140px] truncate px-2 py-1.5">{r.aptName}</td>
                    <td className="whitespace-nowrap px-2 py-1.5">{r.area || "-"}</td>
                    <td className="whitespace-nowrap px-2 py-1.5">{r.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
