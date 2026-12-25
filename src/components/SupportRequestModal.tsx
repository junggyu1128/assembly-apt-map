import { AlertCircle, CheckCircle2, MessageSquareWarning, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";

export function SupportRequestModal() {
  const [open, setOpen] = useState(false);
  const [requestType, setRequestType] = useState<"데이터 오류" | "삭제 요청" | "기타 문의">("데이터 오류");
  const [targetMember, setTargetMember] = useState("");
  const [targetApt, setTargetApt] = useState("");
  const [content, setContent] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetAndClose = () => {
    setOpen(false);
    setDone(false);
    setError(null);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!content.trim()) {
      setError("요청 내용을 입력해 주세요.");
      return;
    }
    setSubmitting(true);
    setError(null);
    const { error: err } = await supabase.from("support_requests").insert({
      request_type: requestType,
      target_member: targetMember.trim() || null,
      target_apt: targetApt.trim() || null,
      content: content.trim(),
      contact_email: contactEmail.trim() || null,
    });
    setSubmitting(false);
    if (err) {
      setError("접수 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
      return;
    }
    setDone(true);
    setTargetMember("");
    setTargetApt("");
    setContent("");
    setContactEmail("");
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-accent"
      >
        <MessageSquareWarning className="size-3.5 text-primary" />
        고객센터 (오류 정정·삭제 요청)
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-xl border bg-card p-5 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-foreground">고객센터 (오류 정정·삭제 요청)</h2>
              <button
                type="button"
                aria-label="닫기"
                onClick={resetAndClose}
                className="rounded-md p-1 text-muted-foreground hover:bg-accent"
              >
                <X className="size-4" />
              </button>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              잘못된 보유 정보, 매도 완료 내역, 실거래가 오매칭 등 데이터 오류나 삭제 요청을 남겨주시면 확인 후 신속히 반영하겠습니다.
            </p>

            {done ? (
              <div className="mt-4 space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
                <div className="flex items-center gap-1.5 font-bold">
                  <CheckCircle2 className="size-4" />
                  <span>요청이 정상적으로 접수되었습니다.</span>
                </div>
                <p>관리자가 검토 후 수정·삭제 조치하겠습니다.</p>
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="rounded-md bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
                >
                  닫기
                </button>
              </div>
            ) : (
              <form onSubmit={onSubmit} className="mt-4 space-y-3 text-xs">
                <label className="block">
                  <span className="mb-1 block font-semibold">요청 유형</span>
                  <select
                    value={requestType}
                    onChange={(e) => setRequestType(e.target.value as any)}
                    className="h-9 w-full rounded-md border bg-background px-2.5"
                  >
                    <option value="데이터 오류">데이터 오류</option>
                    <option value="삭제 요청">삭제 요청</option>
                    <option value="기타 문의">기타 문의</option>
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="mb-1 block font-semibold">관련 의원명 (선택)</span>
                    <input
                      type="text"
                      value={targetMember}
                      onChange={(e) => setTargetMember(e.target.value)}
                      placeholder="예: 홍길동"
                      className="h-9 w-full rounded-md border bg-background px-2.5"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold">관련 아파트 (선택)</span>
                    <input
                      type="text"
                      value={targetApt}
                      onChange={(e) => setTargetApt(e.target.value)}
                      placeholder="예: 반포자이"
                      className="h-9 w-full rounded-md border bg-background px-2.5"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="mb-1 block font-semibold">상세 내용 (필수)</span>
                  <textarea
                    rows={4}
                    required
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="오류 내용과 확인 가능한 근거(신고 기준일 등)를 적어 주세요."
                    className="w-full rounded-md border bg-background p-2.5"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block font-semibold">회신받을 이메일 (선택)</span>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="h-9 w-full rounded-md border bg-background px-2.5"
                  />
                </label>

                {error && (
                  <div className="flex items-start gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-rose-700">
                    <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={resetAndClose}
                    className="rounded-md border px-3 py-1.5 font-semibold hover:bg-accent"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-md bg-primary px-4 py-1.5 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {submitting ? "접수 중…" : "요청 접수"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
