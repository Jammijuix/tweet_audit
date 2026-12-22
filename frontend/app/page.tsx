"use client";

import { useCallback, useEffect, useState } from "react";
import { AuditWorkspace } from "@/components/AuditWorkspace";
import { AuthScreen } from "@/components/AuthScreen";
import { ApiError, apiJson, type Me } from "@/lib/api";
import { SECONDARY_BUTTON } from "@/lib/ui";

const SLOW_START_MS = 3000;

export default function Page() {
  // undefined = still checking, null = logged out
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [note, setNote] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [resetToken, setResetToken] = useState("");

  // A password email opens the site as /#reset=<secret>. Take the secret out of the address bar.
  useEffect(() => {
    const readToken = () => {
      const token = /^#reset=([\w-]+)$/.exec(window.location.hash)?.[1];
      if (!token) return;
      window.history.replaceState(null, "", window.location.pathname);
      setResetToken(token);
    };
    queueMicrotask(readToken);
    window.addEventListener("hashchange", readToken);
    return () => window.removeEventListener("hashchange", readToken);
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
        if (!ignore) setMe(user);
      })
      .catch((err: unknown) => {
        if (ignore) return;
        if (err instanceof ApiError && err.status === 401) setMe(null);
        else setNote(err instanceof Error ? err.message : String(err));
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      ignore = true;
      window.clearTimeout(timer);
    };
  }, [attempt]);

  const refreshMe = useCallback(async () => {
    try {
      setMe(await apiJson<Me>("/api/me"));
    } catch {
      // Keep showing the last known account details.
    }
  }, []);

  if (resetToken) {
    return (
      <AuthScreen
        key={resetToken}
        resetToken={resetToken}
        onLogin={(user) => {
          setMe(user);
          setResetToken("");
        }}
      />
    );
  }
  if (me) {
    return <AuditWorkspace key={me.email} me={me} onChangeMe={setMe} onRefreshMe={refreshMe} />;
  }
  if (me === null) return <AuthScreen onLogin={setMe} />;
  return (
    <main className="flex-1 min-h-dvh flex flex-col items-center justify-center gap-4 px-6 text-center">
      <p role="status" className="text-[14px] text-[var(--text-secondary)]">
        {note || "Loading"}
      </p>
      {note && (
        <button
          type="button"
          className={SECONDARY_BUTTON}
          onClick={() => {
            setNote("");
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </button>
      )}
    </main>
  );
}
