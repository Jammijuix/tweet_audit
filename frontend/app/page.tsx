"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { AuthScreen } from "@/components/AuthScreen";
import { HomePage } from "@/components/HomePage";
import { ApiError, apiJson, type Me } from "@/lib/api";
import { SECONDARY_BUTTON } from "@/lib/ui";
import { forgetMember, rememberMember } from "@/lib/member";

const SLOW_START_MS = 3000;

// The checking tools are big, so visitors on the home page do not download them.
const loadWorkspace = () => import("@/components/AuditWorkspace").then((file) => file.AuditWorkspace);
const AuditWorkspace = dynamic(loadWorkspace, { ssr: false, loading: () => <Loading /> });

type Screen = "home" | "login" | "signup";

export default function Page() {
  // undefined = still checking, null = logged out
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [screen, setScreen] = useState<Screen>("home");
  const [note, setNote] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [resetToken, setResetToken] = useState("");
  const [googleProblem, setGoogleProblem] = useState("");

  // The address says what to show: /#signup, /#login, /#reset=<secret> from a
  // password email, or /#google=<problem> when signing in with Google did not work.
  useEffect(() => {
    const readAddress = () => {
      const { hash, pathname } = window.location;
      const token = /^#reset=([\w-]+)$/.exec(hash)?.[1] ?? "";
      // Take the secret out of the address bar.
      if (token) window.history.replaceState(null, "", pathname);
      setResetToken(token);
      const problem = /^#google=(\w+)$/.exec(hash)?.[1] ?? "";
      setGoogleProblem(problem);
      const signUp = hash === "#signup" || problem === "invite";
      setScreen(signUp ? "signup" : hash === "#login" || problem ? "login" : "home");
    };
    queueMicrotask(readAddress);
    window.addEventListener("hashchange", readAddress);
    return () => window.removeEventListener("hashchange", readAddress);
  }, []);

  useEffect(() => {
    let ignore = false;
    // Free hosting sleeps when nobody visits, and takes about a minute to wake.
    const timer = window.setTimeout(
      () => setNote("Waking the server up. This can take a minute"),
      SLOW_START_MS
    );
    apiJson<Me>("/api/me")
      .then((user) => {
        if (ignore) return;
        rememberMember();
        setMe(user);
      })
      .catch((err: unknown) => {
        if (ignore) return;
        if (err instanceof ApiError && err.status === 401) {
          forgetMember();
          setMe(null);
        } else setNote(err instanceof Error ? err.message : String(err));
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      ignore = true;
      window.clearTimeout(timer);
    };
  }, [attempt]);

  const showHome = me === null && screen === "home" && !resetToken;
  useEffect(() => {
    // Set before the first paint in layout.tsx, to keep the home page from flashing.
    if (showHome) document.documentElement.classList.remove("skip-home");
  }, [showHome]);

  useEffect(() => {
    if (screen === "home") return;
    window.scrollTo(0, 0);
    void loadWorkspace(); // ready by the time the form is filled in
  }, [screen]);

  const refreshMe = useCallback(async () => {
    try {
      setMe(await apiJson<Me>("/api/me"));
    } catch {
      // Keep showing the last known account details.
    }
  }, []);

  const logIn = (user: Me) => {
    rememberMember();
    window.history.replaceState(null, "", window.location.pathname);
    setScreen("home");
    setResetToken("");
    setMe(user);
  };

  const changeMe = useCallback((user: Me | null) => {
    if (!user) {
      forgetMember();
      window.scrollTo(0, 0);
    }
    setMe(user);
  }, []);

  if (resetToken) return <AuthScreen key={resetToken} start="reset" resetToken={resetToken} onLogin={logIn} />;
  if (me) return <AuditWorkspace key={me.email} me={me} onChangeMe={changeMe} onRefreshMe={refreshMe} />;
  if (screen !== "home") return <AuthScreen key={screen + googleProblem} start={screen} googleProblem={googleProblem} onLogin={logIn} />;
  return (
    <>
      <HomePage />
      {me === undefined && (
        <Loading
          note={note}
          onRetry={() => {
            setNote("");
            setAttempt((n) => n + 1);
          }}
        />
      )}
    </>
  );
}

function Loading({ note = "", onRetry }: { note?: string; onRetry?: () => void }) {
  return (
    <main className="loading-page flex flex-1 min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <p role="status" className="text-[16px] text-[var(--text-secondary)]">
        {note || "Loading"}
      </p>
      {note && (
        <button type="button" className={SECONDARY_BUTTON} onClick={onRetry}>
          Try again
        </button>
      )}
    </main>
  );
}
