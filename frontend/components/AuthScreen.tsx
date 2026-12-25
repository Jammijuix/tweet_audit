"use client";
/* eslint-disable @next/next/no-img-element -- the pictures are already small, and there is no image server */

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { apiJson, type Me } from "@/lib/api";
import { CARD, INPUT, PRIMARY_BUTTON, TITLE } from "@/lib/ui";
import amaraNow from "@/images/amara-now.webp";
import amaraThen from "@/images/amara-then.webp";
import { source } from "./HomeParts";
import { SiteHeader } from "./SiteHeader";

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

/** What the address says after a trip to Google that did not work out. */
const GOOGLE_PROBLEMS: Record<string, string> = {
  invite: "You need an invite code to make an account. Type it here, then choose Google again.",
  email: "We could not use that Google account. If you already have an account with that email, log in with your password.",
  cancelled: "You stopped before Google was done. Try again whenever you like.",
  failed: "Google sign-in did not work. Please try again.",
};

const LINK = "font-semibold text-[var(--text-primary)] underline underline-offset-4 cursor-pointer py-2";

interface AuthScreenProps {
  start: "login" | "signup" | "reset";
  onLogin: (me: Me) => void;
  /** From the link in a password email. */
  resetToken?: string;
  googleProblem?: string;
}

export function AuthScreen({ start, onLogin, resetToken, googleProblem = "" }: AuthScreenProps) {
  const [mode, setMode] = useState<Mode>(start);
  const [options, setOptions] = useState({ invite_required: false, reset_available: true, google_available: false });
  const [error, setError] = useState(
    googleProblem && (GOOGLE_PROBLEMS[googleProblem] ?? GOOGLE_PROBLEMS.failed)
  );
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const canUseGoogle = options.google_available && (mode === "login" || mode === "signup");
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

  /** Google needs no password, but a new account still needs the invite code. */
  const goToGoogle = async () => {
    const form = Object.fromEntries(new FormData(formRef.current ?? undefined));
    if (mode === "signup" && options.invite_required && !form.invite_code) {
      setError("Type your invite code first, then choose Google.");
      formRef.current?.querySelector<HTMLInputElement>("[name=invite_code]")?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { url } = await apiJson<{ url: string }>("/api/auth/google/start", "POST", {
        signing_up: mode === "signup",
        invite_code: form.invite_code ?? "",
        about: form.about ?? "",
      });
      window.location.assign(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <main className="flex-1 min-h-dvh bg-[var(--surface-deep)] grid lg:grid-cols-2">
      <SiteHeader />
      <Side isNew={mode === "signup"} />
      <div className="w-full max-w-[460px] mx-auto px-4 pt-[104px] pb-10 self-center space-y-5">
        <div className="space-y-3">
          <h1 className={TITLE}>{COPY[mode].title}</h1>
          <p className="text-[16px] leading-[1.5] text-[var(--text-secondary)]">{COPY[mode].intro}</p>
        </div>

        {sentTo ? (
          <p role="status" className={`${CARD} p-5 text-[16px] leading-[1.5]`}>
            If {sentTo} has an account, a link is on its way. It works for one hour. Check your spam folder if you
            don&apos;t see it.
          </p>
        ) : mode === "forgot" && !options.reset_available ? (
          <p role="status" className={`${CARD} p-5 text-[16px] leading-[1.5]`}>
            Password emails are not set up yet. Ask the person who invited you for help.
          </p>
        ) : (
          <form ref={formRef} key={mode} onSubmit={submit} className={`${CARD} p-5 sm:p-6 space-y-4`}>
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
              <p role="alert" className="text-[15px] text-[var(--negative)]">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy} className={`${PRIMARY_BUTTON} w-full`}>
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {COPY[mode].button}
            </button>
            {canUseGoogle && (
              <>
                <p className="text-center text-[15px] text-[var(--text-secondary)]">or</p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void goToGoogle()}
                  className="w-full min-h-11 px-3 rounded-full border border-[#747775] dark:border-[#8e918f] bg-white dark:bg-[#131314] text-[#1f1f1f] dark:text-[#e3e3e3] text-[15px] font-semibold inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-40"
                >
                  <GoogleLogo />
                  {mode === "signup" ? "Sign up with Google" : "Sign in with Google"}
                </button>
              </>
            )}
          </form>
        )}

        <div className="text-[15px] text-[var(--text-secondary)] text-center space-y-1">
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

/** Beside the form on wide screens: who you were when you sign up, who you are when you come back. */
function Side({ isNew }: { isNew: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`relative overflow-hidden max-lg:hidden ${isNew ? "bg-[#ffb400] text-[#14204a]" : "bg-[#1f45ff] text-white"}`}
    >
      <p className="font-heading font-extrabold tracking-[-0.045em] leading-[0.95] text-[clamp(44px,5vw,76px)] text-balance px-12 pt-[124px]">
        {isNew ? "You moved on. Your tweets didn’t." : "Let your timeline catch up."}
      </p>
      <img
        {...source(isNew ? amaraThen : amaraNow)}
        alt=""
        className="absolute -bottom-8 left-1/2 -translate-x-1/2 h-[62%] w-auto max-w-none"
      />
      <div className="absolute left-10 bottom-12 w-[260px] rounded-[22px] bg-white text-[#14204a] p-5 -rotate-3 shadow-[0_24px_50px_rgb(10_20_70/0.24)]">
        <strong className="text-[15px]">{isNew ? "Amara, 2015" : "Amara, today"}</strong>
        <p className="mt-1.5 text-[18px] leading-[1.35]">
          {isNew
            ? "Told my boss I had food poisoning so I could go to the beach"
            : "Offer letter signed. First day is Monday"}
        </p>
      </div>
    </div>
  );
}

/** Google asks that its logo is never recoloured and always sits on white. */
function GoogleLogo() {
  return (
    <span className="rounded-full bg-white p-1">
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
    </span>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[15px] font-semibold">{label}</span>
      {children}
      {hint && <span className="block text-[13px] text-[var(--text-muted)]">{hint}</span>}
    </label>
  );
}
