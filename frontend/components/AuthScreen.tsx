"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { apiJson, type Me } from "@/lib/api";
import { CARD, INPUT, PRIMARY_BUTTON } from "@/lib/ui";
import { Logo } from "./Logo";

type Mode = "login" | "signup" | "forgot" | "reset";

const COPY: Record<Mode, { title: string; intro: string; button: string }> = {
  login: {
    title: "Welcome back",
    intro: "Log in to check your tweets and see your results.",
    button: "Log in",
  },
  signup: {
    title: "Create your account",
    intro: "Your tweets are checked by AI but never saved on our server. Results stay in this browser.",
    button: "Create account",
  },
  forgot: {
    title: "Forgot your password?",
    intro: "Enter the email you signed up with and we will send you a link to choose a new one.",
    button: "Send me a link",
  },
  reset: {
    title: "Choose a new password",
    intro: "This logs you out everywhere else.",
    button: "Save and log in",
  },
};

const LINK = "font-medium text-[var(--text-primary)] underline underline-offset-4 cursor-pointer py-2";

interface AuthScreenProps {
  start: "login" | "signup" | "reset";
  onLogin: (me: Me) => void;
  /** From the link in a password email. */
  resetToken?: string;
}

export function AuthScreen({ start, onLogin, resetToken }: AuthScreenProps) {
  const [mode, setMode] = useState<Mode>(start);
  const [options, setOptions] = useState({ invite_required: false, reset_available: true });
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);
  const isNewPassword = mode === "signup" || mode === "reset";

  useEffect(() => {
    apiJson<typeof options>("/api/auth/options")
      .then(setOptions)
      .catch(() => {});
  }, []);

  const changeMode = (next: Mode) => {
    setMode(next);
    if (next === "login" || next === "signup") window.history.replaceState(null, "", `#${next}`);
    setError("");
    setSentTo("");
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      if (mode === "forgot") {
        await apiJson("/api/auth/forgot", "POST", form);
        setSentTo(String(form.email));
      } else if (mode === "reset") {
        onLogin(await apiJson<Me>("/api/auth/reset", "POST", { ...form, token: resetToken }));
      } else {
        onLogin(await apiJson<Me>(`/api/auth/${mode}`, "POST", form));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex-1 min-h-dvh flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-[380px] space-y-5">
        <div className="space-y-3">
          <a href="#top" aria-label="TweetAudit home page" className="inline-flex min-h-11 items-center">
            <Logo />
          </a>
          <h1 className="text-[24px] leading-[1.2] font-medium tracking-[-0.02em]">{COPY[mode].title}</h1>
          <p className="text-[14px] leading-[1.5] text-[var(--text-secondary)]">{COPY[mode].intro}</p>
        </div>

        {sentTo ? (
          <p role="status" className={`${CARD} p-4 text-[14px] leading-[1.5]`}>
            If {sentTo} has an account, a link is on its way. It works for one hour. Check your spam folder if you
            don&apos;t see it.
          </p>
        ) : mode === "forgot" && !options.reset_available ? (
          <p role="status" className={`${CARD} p-4 text-[14px] leading-[1.5]`}>
            Password emails are not set up yet. Ask the person who invited you for help.
          </p>
        ) : (
          <form key={mode} onSubmit={submit} className={`${CARD} p-4 space-y-3.5`}>
            {mode !== "reset" && (
              <Field label="Email">
                <input name="email" type="email" required autoComplete="email" className={INPUT} />
              </Field>
            )}
            {mode !== "forgot" && (
              <Field
                label={mode === "reset" ? "New password" : "Password"}
                hint={isNewPassword ? "At least 8 characters" : undefined}
              >
                <input
                  name="password"
                  type="password"
                  required
                  minLength={isNewPassword ? 8 : undefined}
                  maxLength={128}
                  autoComplete={isNewPassword ? "new-password" : "current-password"}
                  className={INPUT}
                />
              </Field>
            )}
            {mode === "signup" && (
              <Field
                label="What do you do?"
                hint="Your tweets are judged for your kind of work. You can change this later"
              >
                <input name="about" maxLength={200} placeholder="Nurse, student, sex educator" className={INPUT} />
              </Field>
            )}
            {mode === "signup" && options.invite_required && (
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
              {COPY[mode].button}
            </button>
          </form>
        )}

        <div className="text-[13px] text-[var(--text-secondary)] text-center space-y-1">
          {mode === "login" ? (
            <>
              <p>
                <button type="button" className={LINK} onClick={() => changeMode("forgot")}>
                  Forgot password?
                </button>
              </p>
              <p>
                New here?{" "}
                <button type="button" className={LINK} onClick={() => changeMode("signup")}>
                  Create an account
                </button>
              </p>
            </>
          ) : mode === "reset" ? (
            <button type="button" className={LINK} onClick={() => changeMode("forgot")}>
              Send me a new link
            </button>
          ) : (
            <p>
              {mode === "signup" && "Already have an account? "}
              <button type="button" className={LINK} onClick={() => changeMode("login")}>
                {mode === "signup" ? "Log in" : "Back to log in"}
              </button>
            </p>
          )}
        </div>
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
