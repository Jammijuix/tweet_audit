"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Play, Pause, Square, AlertCircle } from "lucide-react";
import { HeaderBar } from "@/components/HeaderBar";
import { UploadDropzone } from "@/components/UploadDropzone";
import { AuditConfigPanel } from "@/components/AuditConfigPanel";
import { ResultsDashboard } from "@/components/ResultsDashboard";
import { loadArchiveFromFiles } from "@/lib/archivePreview";
import {
  clearPersonaState,
  createEmptyPersonaState,
  loadPersonaState,
  mergeAuditedIds,
  mergeFlaggedTweets,
  savePersonaState,
} from "@/lib/auditState";
import {
  API_BASE_URL,
  CLIENT_BATCH_SIZE,
  type ArchiveSummary,
  type BackendStatus,
  type BatchAuditResponse,
  type FlaggedTweet,
  type ParsedTweet,
  type PersonaId,
  type ThemeMode,
} from "@/lib/types";

const BARE_TCO_REGEX = /^(?:https?:\/\/t\.co\/\S+\s*)+$/i;
const AUTO_CONCURRENCY = 1;
const WAVE_COOLDOWN_MS = 2500;
const THEME_STORAGE_KEY = "tweetaudit_theme";
const LAST_PERSONA_KEY = "tweetaudit_last_persona";
const LAST_USERNAME_KEY = "tweetaudit_last_username";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function applyThemeClass(mode: ThemeMode) {
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = mode === "dark" || (mode === "system" && prefersDark);
  document.documentElement.classList.toggle("dark", isDark);
}

export default function AuditPage() {
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  const [themeMode, setThemeMode] = useState<ThemeMode>("system");

  const [archiveSummary, setArchiveSummary] = useState<ArchiveSummary | null>(null);
  const [originalTweets, setOriginalTweets] = useState<ParsedTweet[]>([]);
  const [extractingStatus, setExtractingStatus] = useState<string>("");
  const [fileError, setFileError] = useState<string>("");

  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [skipLinkOnly, setSkipLinkOnly] = useState<boolean>(true);
  const [skipAlreadyAudited, setSkipAlreadyAudited] = useState<boolean>(true);
  const [selectedPersona, setSelectedPersona] = useState<PersonaId>("corporate");
  const [sampleLimit, setSampleLimit] = useState<number>(0);
  const [username, setUsername] = useState<string>("");

  const [auditedIds, setAuditedIds] = useState<Set<string>>(() => new Set());
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());
  const [keptIds, setKeptIds] = useState<Set<string>>(() => new Set());

  const [isAuditing, setIsAuditing] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string>("");
  const [auditedCount, setAuditedCount] = useState<number>(0);
  const [targetCount, setTargetCount] = useState<number>(0);
  const [flaggedTweets, setFlaggedTweets] = useState<FlaggedTweet[]>([]);
  const [hasRun, setHasRun] = useState<boolean>(false);
  const [statusNote, setStatusNote] = useState<string>("");

  const runQueueRef = useRef<ParsedTweet[]>([]);
  const nextIndexRef = useRef<number>(0);
  const pauseRequestedRef = useRef<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const startedAtRef = useRef<number>(0);

  const auditedIdsRef = useRef<Set<string>>(new Set());
  const flaggedTweetsRef = useRef<FlaggedTweet[]>([]);
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const keptIdsRef = useRef<Set<string>>(new Set());

  // Restore last active persona & handle on return/reload (zero server DB)
  useEffect(() => {
    let ignore = false;
    async function restorePreferences() {
      const savedPersona = window.localStorage.getItem(LAST_PERSONA_KEY) as PersonaId | null;
      const savedUsername = window.localStorage.getItem(LAST_USERNAME_KEY);
      if (ignore) return;
      if (
        savedPersona === "corporate" ||
        savedPersona === "anti_cringe" ||
        savedPersona === "naija_street" ||
        savedPersona === "sfw" ||
        savedPersona === "clumsy_takes"
      ) {
        setSelectedPersona(savedPersona);
      }
      if (savedUsername) {
        setUsername(savedUsername);
      }
    }
    void restorePreferences();
    return () => {
      ignore = true;
    };
  }, []);

  const handleSelectPersona = (persona: PersonaId) => {
    setSelectedPersona(persona);
    window.localStorage.setItem(LAST_PERSONA_KEY, persona);
  };

  const handleChangeUsername = (value: string) => {
    setUsername(value);
    if (value.trim()) {
      window.localStorage.setItem(LAST_USERNAME_KEY, value.trim());
    }
  };

  // Warn before accidentally leaving or pressing Back while an audit is running
  useEffect(() => {
    if (!isAuditing) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isAuditing]);

  // Sync saved theme preference and watch OS theme changes when set to "system"
  useEffect(() => {
    let ignore = false;
    async function initTheme() {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY) as ThemeMode | null;
      const initial: ThemeMode =
        stored === "light" || stored === "dark" || stored === "system" ? stored : "system";
      if (!ignore) {
        setThemeMode(initial);
        applyThemeClass(initial);
      }
    }
    void initTheme();
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    applyThemeClass(themeMode);
    if (themeMode !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => applyThemeClass("system");
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, [themeMode]);

  const handleChangeTheme = (mode: ThemeMode) => {
    setThemeMode(mode);
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    applyThemeClass(mode);
  };

  useEffect(() => {
    auditedIdsRef.current = auditedIds;
  }, [auditedIds]);

  useEffect(() => {
    flaggedTweetsRef.current = flaggedTweets;
  }, [flaggedTweets]);

  useEffect(() => {
    deletedIdsRef.current = deletedIds;
  }, [deletedIds]);

  useEffect(() => {
    keptIdsRef.current = keptIds;
  }, [keptIds]);

  const persistCurrentState = useCallback(
    (
      archiveKey: string,
      persona: PersonaId,
      nextAudited: Set<string>,
      nextFlagged: FlaggedTweet[],
      nextDeleted: Set<string>,
      nextKept: Set<string>
    ) => {
      if (!archiveKey) return;
      savePersonaState({
        archiveKey,
        persona,
        auditedIds: Array.from(nextAudited),
        flaggedTweets: nextFlagged,
        deletedIds: Array.from(nextDeleted),
        keptIds: Array.from(nextKept),
        updatedAt: new Date().toISOString(),
      });
    },
    []
  );

  const activeArchiveKey = archiveSummary?.archiveKey ?? "";

  useEffect(() => {
    let ignore = false;
    async function restore() {
      if (!activeArchiveKey) {
        if (ignore) return;
        setAuditedIds(new Set());
        setFlaggedTweets([]);
        setDeletedIds(new Set());
        setKeptIds(new Set());
        setHasRun(false);
        setAuditedCount(0);
        setTargetCount(0);
        setIsPaused(false);
        return;
      }
      const saved = loadPersonaState(activeArchiveKey, selectedPersona);
      if (ignore) return;
      const nextAudited = new Set(saved.auditedIds);
      const nextDeleted = new Set(saved.deletedIds);
      const nextKept = new Set(saved.keptIds);
      setAuditedIds(nextAudited);
      setFlaggedTweets(saved.flaggedTweets);
      setDeletedIds(nextDeleted);
      setKeptIds(nextKept);
      setHasRun(saved.flaggedTweets.length > 0 || saved.auditedIds.length > 0);
      setAuditedCount(0);
      setTargetCount(0);
      setIsPaused(false);
    }
    void restore();
    return () => {
      ignore = true;
    };
  }, [activeArchiveKey, selectedPersona]);

  const checkBackendHealth = useCallback(async () => {
    setBackendStatus("checking");
    try {
      const res = await fetch(`${API_BASE_URL}/`, { cache: "no-store" });
      setBackendStatus(res.ok ? "online" : "offline");
    } catch {
      setBackendStatus("offline");
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    async function initHealth() {
      try {
        const res = await fetch(`${API_BASE_URL}/`, { cache: "no-store" });
        if (!ignore) setBackendStatus(res.ok ? "online" : "offline");
      } catch {
        if (!ignore) setBackendStatus("offline");
      }
    }
    void initHealth();
    return () => {
      ignore = true;
    };
  }, []);

  const filteredTweetsInRange = useMemo(() => {
    if (originalTweets.length === 0) return [];
    const startMs = startDate ? Date.parse(`${startDate}T00:00:00.000Z`) : Number.NEGATIVE_INFINITY;
    const endMs = endDate ? Date.parse(`${endDate}T23:59:59.999Z`) : Number.POSITIVE_INFINITY;

    return originalTweets.filter((t) => {
      if (t.timestampMs > 0) {
        if (t.timestampMs < startMs || t.timestampMs > endMs) return false;
      }
      if (skipLinkOnly && BARE_TCO_REGEX.test(t.full_text.trim())) {
        return false;
      }
      return true;
    });
  }, [originalTweets, startDate, endDate, skipLinkOnly]);

  const remainingTweetsToAudit = useMemo(() => {
    if (!skipAlreadyAudited) return filteredTweetsInRange;
    return filteredTweetsInRange.filter((t) => !auditedIds.has(t.id));
  }, [filteredTweetsInRange, skipAlreadyAudited, auditedIds]);

  const handleSelectFiles = async (files: File[]) => {
    setFileError("");
    setApiError("");

    try {
      const loaded = await loadArchiveFromFiles(files, (msg) => setExtractingStatus(msg));
      setArchiveSummary(loaded.summary);
      setOriginalTweets(loaded.originalTweets);
      setStartDate(loaded.summary.earliestDateIso ?? "");
      setEndDate(loaded.summary.latestDateIso ?? "");
    } catch (err: unknown) {
      setArchiveSummary(null);
      setOriginalTweets([]);
      setFileError(err instanceof Error ? err.message : "Could not read selected archive");
    } finally {
      setExtractingStatus("");
    }
  };

  const handleClearSession = () => {
    abortControllerRef.current?.abort();
    pauseRequestedRef.current = false;
    runQueueRef.current = [];
    nextIndexRef.current = 0;

    setArchiveSummary(null);
    setOriginalTweets([]);
    setExtractingStatus("");
    setStartDate("");
    setEndDate("");
    setFileError("");
    setApiError("");
    setIsAuditing(false);
    setIsPaused(false);
    setAuditedCount(0);
    setTargetCount(0);
    setStatusNote("");
  };

  const handleResetSavedHistory = () => {
    clearPersonaState(activeArchiveKey, selectedPersona);
    const empty = createEmptyPersonaState(activeArchiveKey, selectedPersona);
    setAuditedIds(new Set(empty.auditedIds));
    setFlaggedTweets(empty.flaggedTweets);
    setDeletedIds(new Set(empty.deletedIds));
    setKeptIds(new Set(empty.keptIds));
    setHasRun(false);
    setAuditedCount(0);
    setTargetCount(0);
    setStatusNote("");
  };

  const handleToggleDeleted = (id: string) => {
    setDeletedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      persistCurrentState(activeArchiveKey, selectedPersona, auditedIdsRef.current, flaggedTweetsRef.current, next, keptIdsRef.current);
      return next;
    });
  };

  const handleToggleKeep = (id: string) => {
    setKeptIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      persistCurrentState(activeArchiveKey, selectedPersona, auditedIdsRef.current, flaggedTweetsRef.current, deletedIdsRef.current, next);
      return next;
    });
  };

  const runBatchLoop = async () => {
    setIsAuditing(true);
    setIsPaused(false);
    setHasRun(true);
    setApiError("");
    pauseRequestedRef.current = false;
    startedAtRef.current = Date.now();
    const startingCompleted = nextIndexRef.current;

    const queue = runQueueRef.current;
    const handle = username.trim() || "i/web";
    const concurrency = AUTO_CONCURRENCY;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    let completedInThisLoop = startingCompleted;
    let encounteredError: Error | null = null;

    const processSingleBatch = async (batch: ParsedTweet[]) => {
      const response = await fetch(`${API_BASE_URL}/api/audit/batch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          persona: selectedPersona,
          username: handle,
          tweets: batch.map((t) => ({
            id: t.id,
            full_text: t.full_text,
            created_at: t.created_at,
          })),
        }),
      });

      if (!response.ok) {
        let detail = `${response.status} ${response.statusText}`;
        try {
          const errBody = (await response.json()) as { detail?: string };
          if (errBody?.detail) detail = errBody.detail;
        } catch {
          // Ignore non-JSON error body
        }
        throw new Error(detail);
      }

      const data = (await response.json()) as BatchAuditResponse;

      const nextAuditedSet = new Set(
        mergeAuditedIds(
          Array.from(auditedIdsRef.current),
          batch.map((t) => t.id)
        )
      );
      const nextFlaggedList =
        data.flagged_tweets?.length > 0
          ? mergeFlaggedTweets(flaggedTweetsRef.current, data.flagged_tweets)
          : flaggedTweetsRef.current;

      auditedIdsRef.current = nextAuditedSet;
      flaggedTweetsRef.current = nextFlaggedList;
      setAuditedIds(nextAuditedSet);
      setFlaggedTweets(nextFlaggedList);
      persistCurrentState(
        activeArchiveKey,
        selectedPersona,
        nextAuditedSet,
        nextFlaggedList,
        deletedIdsRef.current,
        keptIdsRef.current
      );

      completedInThisLoop += batch.length;
      setAuditedCount(completedInThisLoop);

      const elapsedSec = Math.max(1, (Date.now() - startedAtRef.current) / 1000);
      const doneThisRun = completedInThisLoop - startingCompleted;
      const ratePerMin = Math.round((doneThisRun / elapsedSec) * 60);
      const remaining = Math.max(0, queue.length - completedInThisLoop);
      const etaMin = ratePerMin > 0 ? Math.ceil(remaining / ratePerMin) : 0;
      setStatusNote(
        ratePerMin > 0
          ? `${ratePerMin.toLocaleString()}/min${remaining > 0 ? `, ~${etaMin}m left` : ""}`
          : ""
      );
      setBackendStatus("online");
    };

    try {
      while (nextIndexRef.current < queue.length) {
        if (pauseRequestedRef.current) {
          setIsPaused(true);
          return;
        }

        const wave: ParsedTweet[][] = [];
        for (let w = 0; w < concurrency && nextIndexRef.current < queue.length; w += 1) {
          const batch = queue.slice(nextIndexRef.current, nextIndexRef.current + CLIENT_BATCH_SIZE);
          nextIndexRef.current += batch.length;
          wave.push(batch);
        }

        const results = await Promise.allSettled(wave.map((b) => processSingleBatch(b)));
        const firstRejected = results.find((r) => r.status === "rejected");
        if (firstRejected && firstRejected.status === "rejected") {
          const reason = firstRejected.reason;
          if (reason instanceof DOMException && reason.name === "AbortError") {
            return;
          }
          encounteredError = reason instanceof Error ? reason : new Error(String(reason));
          const completedCountInWave = results.reduce(
            (acc, r, idx) => (r.status === "fulfilled" ? acc + wave[idx].length : acc),
            0
          );
          const waveTotal = wave.reduce((acc, b) => acc + b.length, 0);
          if (completedCountInWave < waveTotal) {
            nextIndexRef.current = Math.max(0, nextIndexRef.current - (waveTotal - completedCountInWave));
          }
          break;
        }

        if (nextIndexRef.current < queue.length && !pauseRequestedRef.current) {
          await sleep(WAVE_COOLDOWN_MS);
        }
      }

      if (encounteredError) {
        setApiError(encounteredError.message);
        setIsPaused(nextIndexRef.current < queue.length);
      }
    } finally {
      abortControllerRef.current = null;
      setIsAuditing(false);
    }
  };

  const handleStartAudit = async () => {
    if (remainingTweetsToAudit.length === 0) {
      setFileError(
        filteredTweetsInRange.length > 0
          ? "Every tweet in this range is already audited"
          : "No original tweets found in this date range"
      );
      return;
    }

    const queue =
      sampleLimit > 0 ? remainingTweetsToAudit.slice(0, sampleLimit) : remainingTweetsToAudit;

    runQueueRef.current = queue;
    nextIndexRef.current = 0;
    setAuditedCount(0);
    setTargetCount(queue.length);
    setStatusNote("");

    await runBatchLoop();
  };

  const handlePause = () => {
    pauseRequestedRef.current = true;
  };

  const handleResume = async () => {
    if (nextIndexRef.current < runQueueRef.current.length) {
      await runBatchLoop();
    }
  };

  const handleStop = () => {
    pauseRequestedRef.current = true;
    abortControllerRef.current?.abort();
    setIsAuditing(false);
    setIsPaused(false);
  };

  const plannedCount =
    sampleLimit > 0
      ? Math.min(sampleLimit, remainingTweetsToAudit.length)
      : remainingTweetsToAudit.length;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--surface-page)]">
      <HeaderBar
        backendStatus={backendStatus}
        hasSessionData={Boolean(archiveSummary)}
        isSidebarOpen={isSidebarOpen}
        themeMode={themeMode}
        onToggleSidebar={() => setIsSidebarOpen((open) => !open)}
        onChangeTheme={handleChangeTheme}
        onRetryHealth={checkBackendHealth}
        onClearSession={handleClearSession}
      />

      <div className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-8">
        <div
          className={`grid grid-cols-1 gap-8 items-start ${
            isSidebarOpen ? "lg:grid-cols-[300px_minmax(0,1fr)]" : "lg:grid-cols-1"
          }`}
        >
          {/* Collapsible left control rail */}
          {isSidebarOpen && (
            <aside className="space-y-6 lg:sticky lg:top-20">
              <UploadDropzone
                summary={archiveSummary}
                extractingStatus={extractingStatus}
                error={fileError}
                disabled={isAuditing}
                onSelectFiles={handleSelectFiles}
                onClearFile={handleClearSession}
              />

              <AuditConfigPanel
                selectedPersona={selectedPersona}
                onSelectPersona={handleSelectPersona}
                startDate={startDate}
                endDate={endDate}
                earliestDate={archiveSummary?.earliestDateIso ?? null}
                latestDate={archiveSummary?.latestDateIso ?? null}
                onChangeDateRange={(s, e) => {
                  setStartDate(s);
                  setEndDate(e);
                }}
                rangeCount={filteredTweetsInRange.length}
                remainingCount={remainingTweetsToAudit.length}
                savedAuditedCount={auditedIds.size}
                skipAlreadyAudited={skipAlreadyAudited}
                onToggleSkipAlreadyAudited={setSkipAlreadyAudited}
                onResetSavedHistory={handleResetSavedHistory}
                skipLinkOnly={skipLinkOnly}
                onToggleSkipLinkOnly={setSkipLinkOnly}
                sampleLimit={sampleLimit}
                onChangeLimit={setSampleLimit}
                username={username}
                onChangeUsername={handleChangeUsername}
                disabled={isAuditing}
              />

              <div className="space-y-2 pt-2">
                {isAuditing ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handlePause}
                      className="flex-1 h-10 px-4 rounded-[8px] bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] border border-[var(--hairline-strong)] text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer"
                    >
                      <Pause className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Pause
                    </button>
                    <button
                      type="button"
                      onClick={handleStop}
                      aria-label="Stop audit"
                      className="h-10 w-10 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors duration-150 cursor-pointer"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" strokeWidth={1.5} />
                    </button>
                  </div>
                ) : isPaused ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleResume}
                      className="flex-1 h-10 px-4 rounded-[8px] bg-[var(--accent-fill)] hover:bg-[var(--accent-fill-hover)] text-[13px] font-medium text-[var(--accent-ink)] inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.5} />
                      Resume ({(targetCount - auditedCount).toLocaleString()})
                    </button>
                    <button
                      type="button"
                      onClick={handleStartAudit}
                      className="h-10 px-3 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors duration-150 cursor-pointer"
                    >
                      Restart
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartAudit}
                    disabled={!archiveSummary || plannedCount === 0}
                    className="w-full h-10 px-4 rounded-[8px] bg-[var(--accent-fill)] hover:bg-[var(--accent-fill-hover)] disabled:opacity-35 disabled:cursor-not-allowed text-[13px] font-medium text-[var(--accent-ink)] inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer tabular-nums"
                  >
                    {extractingStatus ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
                        Reading archive
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.5} />
                        {archiveSummary
                          ? `Start audit (${plannedCount.toLocaleString()})`
                          : "Start audit"}
                      </>
                    )}
                  </button>
                )}

                {backendStatus === "offline" && (
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed pt-1">
                    Start the backend with{" "}
                    <code className="font-mono text-[var(--text-primary)]">
                      uvicorn scr.main:app --port 8000
                    </code>
                  </p>
                )}
              </div>
            </aside>
          )}

          {/* Right reading & review workspace */}
          <main className="min-w-0 space-y-6">
            {apiError && (
              <div className="rounded-[12px] border border-[var(--negative)]/25 bg-[var(--negative)]/10 px-4 py-3 text-[13px] text-[var(--text-primary)] flex items-start gap-2.5">
                <AlertCircle className="h-4 w-4 text-[var(--negative)] shrink-0 mt-0.5" strokeWidth={1.5} />
                <span className="break-words min-w-0">{apiError}</span>
              </div>
            )}

            {hasRun ? (
              <ResultsDashboard
                totalAudited={auditedCount}
                totalTarget={targetCount}
                isAuditing={isAuditing}
                isPaused={isPaused}
                selectedPersona={selectedPersona}
                tweets={flaggedTweets}
                deletedIds={deletedIds}
                keptIds={keptIds}
                onToggleDeleted={handleToggleDeleted}
                onToggleKeep={handleToggleKeep}
                statusNote={statusNote}
              />
            ) : (
              <div className="rounded-[16px] border border-[var(--hairline)] bg-[var(--surface-card)] px-8 py-20 text-center space-y-3">
                <h1 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
                  Review old posts without uploading your archive
                </h1>
                <p className="text-[14px] leading-[1.6] text-[var(--text-secondary)] max-w-[46ch] mx-auto">
                  Drop your X data zip in the side panel. Photos and videos stay on your computer,
                  and only flagged posts appear here for quick review and deletion
                </p>
                <div className="pt-4 flex flex-wrap justify-center gap-x-8 gap-y-2 text-xs text-[var(--text-muted)]">
                  <span>1. Request archive in X settings</span>
                  <span>2. Drop the .zip file directly</span>
                  <span>3. Open flagged links to delete</span>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
