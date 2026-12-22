"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { apiJson, type Me } from "@/lib/api";
import { CARD, INPUT, PRIMARY_BUTTON } from "@/lib/ui";
import { Logo } from "./Logo";

export function AuthScreen({ onLogin }: { onLogin: (me: Me) => void }) {
  const [mode, setMode] = useState<"signup" | "login">("login");
  const [inviteRequired, setInviteRequired] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isSignUp = mode === "signup";

  useEffect(() => {
    apiJson<{ invite_required: boolean }>("/api/auth/options")
      .then((options) => setInviteRequired(options.invite_required))
      .catch(() => {});
  }, []);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      onLogin(await apiJson<Me>(`/api/auth/${mode}`, "POST", form));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <main className="flex-1 min-h-dvh flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-[380px] space-y-5">
        <div className="space-y-3">
          <Logo />
          <h1 className="text-[24px] leading-[1.2] font-medium tracking-[-0.02em]">
            Find the old tweets that could hurt you
          </h1>
          <p className="text-[14px] leading-[1.5] text-[var(--text-secondary)]">
            Your tweets are checked by AI but never saved on our server. Results stay in this browser.
          </p>
        </div>

        <form onSubmit={submit} className={`${CARD} p-4 space-y-3.5`}>
          <Field label="Email">
            <input name="email" type="email" required autoComplete="email" className={INPUT} />
          </Field>
          <Field label="Password" hint={isSignUp ? "At least 8 characters" : undefined}>
            <input
              name="password"
              type="password"
              required
              minLength={isSignUp ? 8 : undefined}
              maxLength={128}
              autoComplete={isSignUp ? "new-password" : "current-password"}
              className={INPUT}
            />
          </Field>
          {isSignUp && (
            <Field label="What do you do?" hint="Your tweets are judged for your kind of work. You can change this later">
              <input name="about" maxLength={200} placeholder="Nurse, student, sex educator" className={INPUT} />
            </Field>
          )}
          {isSignUp && inviteRequired && (
            <Field label="Invite code">
              <input name="invite_code" required maxLength={100} autoComplete="off" className={INPUT} />
            </Field>
          )}
          {error && (
            <p role="alert" className="text-[13px] text-[var(--negative)]">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy} className={`${PRIMARY_BUTTON} w-full`}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isSignUp ? "Create account" : "Log in"}
          </button>
        </form>

        <p className="text-[13px] text-[var(--text-secondary)] text-center">
          {isSignUp ? "Already have an account?" : "New here?"}{" "}
          <button
            type="button"
            className="font-medium text-[var(--text-primary)] underline underline-offset-4 cursor-pointer py-2"
            onClick={() => {
              setMode(isSignUp ? "login" : "signup");
              setError("");
            }}
          >
            {isSignUp ? "Log in" : "Create an account"}
          </button>
        </p>
      </div>
    </main>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[13px] font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-[var(--text-muted)]">{hint}</span>}
    </label>
  );
}
