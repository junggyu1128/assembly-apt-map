import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { DISCLAIMER } from "@/data/holdings";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/auth")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ to: "/admin" });
  },
  head: () => ({
    meta: [
      { title: "관리자 로그인 | 정치인따라강남가자" },
      { name: "description", content: "정치인따라강남가자 관리자 로그인" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const signIn = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setBusy(true);
    setError("");
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (signInError) {
      setBusy(false);
      setError("이메일 또는 비밀번호가 올바르지 않습니다.");
      return;
    }
    await navigate({ to: "/admin", replace: true });
  };

  return (
    <div className="flex min-h-dvh flex-col bg-secondary">
      <main className="flex flex-1 items-center justify-center px-4">
        <div className="w-full max-w-sm rounded-2xl border bg-card p-6 shadow-sheet">
          <div className="text-center">
            <img src="/favicon.png" alt="" className="mx-auto size-12 object-contain" />
            <h1 className="mt-3 text-lg font-extrabold tracking-tight text-foreground">관리자 로그인</h1>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Supabase에 등록된 관리자 이메일과 비밀번호로 로그인해 주세요.
            </p>
          </div>

          <form onSubmit={signIn} className="mt-5 space-y-3">
            <div>
              <label htmlFor="admin-email" className="block text-xs font-medium text-foreground">
                이메일
              </label>
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="email"
                placeholder="junggyu1128@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-hidden focus-visible:ring-3 focus-visible:ring-ring/40"
              />
            </div>

            <div>
              <label htmlFor="admin-login-password" className="block text-xs font-medium text-foreground">
                비밀번호
              </label>
              <input
                id="admin-login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-hidden focus-visible:ring-3 focus-visible:ring-ring/40"
              />
            </div>

            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || !email.trim() || !password}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
            >
              <Lock className="size-4" />
              {busy ? "로그인하는 중…" : "로그인"}
            </button>
          </form>

          <div className="mt-5 text-center">
            <Link
              to="/"
              search={{}}
              className="inline-block text-xs text-muted-foreground underline-offset-4 hover:underline"
            >
              지도로 돌아가기
            </Link>
          </div>
        </div>
      </main>
      <p className="px-3 py-2 text-center text-[10px] leading-tight text-muted-foreground">{DISCLAIMER}</p>
    </div>
  );
}
