import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquareWarning, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface SupportRow {
  id: string;
  request_type: string;
  target_member: string | null;
  target_apt: string | null;
  content: string;
  contact_email: string | null;
  status: "접수됨" | "처리 중" | "처리 완료" | "반려";
  admin_note: string | null;
  created_at: string;
}

const STATUS_STYLE: Record<string, string> = {
  "접수됨": "bg-amber-100 text-amber-800 border-amber-200",
  "처리 중": "bg-sky-100 text-sky-800 border-sky-200",
  "처리 완료": "bg-emerald-100 text-emerald-800 border-emerald-200",
  "반려": "bg-slate-100 text-slate-700 border-slate-200",
};

export function AdminSupportRequests() {
  const queryClient = useQueryClient();

  const list = useQuery({
    queryKey: ["admin-support-requests"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("support_requests")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message);
      return (data ?? []) as SupportRow[];
    },
  });

  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: SupportRow["status"] }) => {
      const { error } = await supabase
        .from("support_requests")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-support-requests"] }),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("support_requests").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-support-requests"] }),
  });

  const rows = list.data ?? [];
  const pendingCount = rows.filter((r) => r.status === "접수됨" || r.status === "처리 중").length;

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-base font-bold text-foreground">
          <MessageSquareWarning className="size-4 text-primary" />
          <span>고객센터 오류 정정·삭제 요청 ({rows.length}건)</span>
        </h2>
        {pendingCount > 0 && (
          <span className="rounded-full border border-amber-200 bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
            미처리 {pendingCount}건
          </span>
        )}
      </div>

      {list.isPending && <p className="mt-3 text-xs text-muted-foreground">요청 내역을 불러오는 중…</p>}
      {list.isError && <p className="mt-3 text-xs text-destructive">내역을 불러오지 못했습니다. SQL을 먼저 실행했는지 확인해 주세요.</p>}
      {!list.isPending && !list.isError && rows.length === 0 && (
        <p className="mt-3 text-xs text-muted-foreground">접수된 요청이 없습니다.</p>
      )}

      {rows.length > 0 && (
        <ul className="mt-3 space-y-2.5">
          {rows.map((r) => (
            <li key={r.id} className="rounded-lg border bg-background p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${STATUS_STYLE[r.status] ?? ""}`}>
                    {r.status}
                  </span>
                  <span className="font-bold text-foreground">{r.request_type}</span>
                  {(r.target_member || r.target_apt) && (
                    <span className="text-muted-foreground">
                      · {[r.target_member, r.target_apt].filter(Boolean).join(" / ")}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={r.status}
                    onChange={(e) => updateStatus.mutate({ id: r.id, status: e.target.value as SupportRow["status"] })}
                    className="h-7 rounded border bg-card px-1.5 text-[11px]"
                  >
                    <option value="접수됨">접수됨</option>
                    <option value="처리 중">처리 중</option>
                    <option value="처리 완료">처리 완료</option>
                    <option value="반려">반려</option>
                  </select>
                  <button
                    type="button"
                    aria-label="요청 삭제"
                    onClick={() => {
                      if (window.confirm("이 요청 내역을 삭제할까요?")) remove.mutate(r.id);
                    }}
                    className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
              <p className="mt-2 whitespace-pre-wrap leading-relaxed text-foreground">{r.content}</p>
              <p className="mt-1.5 text-[10px] text-muted-foreground">
                {new Date(r.created_at).toLocaleString("ko-KR")}
                {r.contact_email ? ` · 회신: ${r.contact_email}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
