"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Play, Pause, Square, Terminal, AlertTriangle } from "lucide-react";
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
} from "@/lib/types";

const BARE_TCO_REGEX = /^(?:https?:\/\/t\.co\/\S+\s*)+$/i;
const AUTO_CONCURRENCY = 1;
const WAVE_COOLDOWN_MS = 2500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export default function AuditPage() {
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");

  // Ephemeral session archive state (tweet text stays in tab memory only)
  const [archiveSummary, setArchiveSummary] = useState<ArchiveSummary | null>(null);
  const [originalTweets, setOriginalTweets] = useState<ParsedTweet[]>([]);
  const [extractingStatus, setExtractingStatus] = useState<string>("");
  const [fileError, setFileError] = useState<string>("");

  // Date range, persona & speed configuration
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [skipLinkOnly, setSkipLinkOnly] = useState<boolean>(true);
  const [skipAlreadyAudited, setSkipAlreadyAudited] = useState<boolean>(true);
  const [selectedPersona, setSelectedPersona] = useState<PersonaId>("corporate");
  const [sampleLimit, setSampleLimit] = useState<number>(0);
  const [username, setUsername] = useState<string>("");

  // Saved local browser history (mirrors CLI state.py without any server DB)
  const [auditedIds, setAuditedIds] = useState<Set<string>>(() => new Set());
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());
  const [keptIds, setKeptIds] = useState<Set<string>>(() => new Set());

  // Batched audit execution state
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

  // Refs for latest saved state inside async worker loops
  const auditedIdsRef = useRef<Set<string>>(new Set());
  const flaggedTweetsRef = useRef<FlaggedTweet[]>([]);
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const keptIdsRef = useRef<Set<string>>(new Set());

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
      persona: PersonaId,
      nextAudited: Set<string>,
      nextFlagged: FlaggedTweet[],
      nextDeleted: Set<string>,
      nextKept: Set<string>
    ) => {
      savePersonaState({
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

  // Restore saved local history whenever persona changes (matches state.py resume)
  useEffect(() => {
    let ignore = false;
    async function restore() {
      const saved = loadPersonaState(selectedPersona);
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
  }, [selectedPersona]);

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

      // Default to ALL years so users can scan from account inception to today right away
      setStartDate(loaded.summary.earliestDateIso ?? "");
      setEndDate(loaded.summary.latestDateIso ?? "");
    } catch (err: unknown) {
      setArchiveSummary(null);
      setOriginalTweets([]);
      setFileError(err instanceof Error ? err.message : "Could not read selected archive.");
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
    clearPersonaState(selectedPersona);
    const empty = createEmptyPersonaState(selectedPersona);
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
      persistCurrentState(selectedPersona, auditedIdsRef.current, flaggedTweetsRef.current, next, keptIdsRef.current);
      return next;
    });
  };

  const handleToggleKeep = (id: string) => {
    setKeptIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      persistCurrentState(selectedPersona, auditedIdsRef.current, flaggedTweetsRef.current, deletedIdsRef.current, next);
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

      // Record audited IDs & flagged tweets locally (mirrors CLI state.py)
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
          ? `~${ratePerMin.toLocaleString()} tweets/min${remaining > 0 ? ` • ~${etaMin} min left` : ""}`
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
          // Rewind pointer to the start of the failed wave so Resume retries cleanly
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

        if (
          nextIndexRef.current < queue.length &&
          !pauseRequestedRef.current
        ) {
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
          ? "All tweets in this range have already been audited! Uncheck 'Skip already-audited' or reset history to re-scan."
          : "No original tweets found inside the selected date range."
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
    <div className="min-h-screen flex flex-col">
      <HeaderBar
        backendStatus={backendStatus}
        hasSessionData={Boolean(archiveSummary)}
        onRetryHealth={checkBackendHealth}
        onClearSession={handleClearSession}
      />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        {backendStatus === "offline" && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-start sm:items-center gap-2">
            <Terminal className="h-4 w-4 text-amber-300 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              FastAPI backend is not reachable at <code className="font-mono">{API_BASE_URL}</code>.
              Start it with{" "}
              <code className="font-mono bg-slate-950/80 px-1.5 py-0.5 rounded">
                uvicorn scr.main:app --reload --port 8000
              </code>
            </span>
          </div>
        )}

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
          onSelectPersona={setSelectedPersona}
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
          onChangeUsername={setUsername}
          disabled={isAuditing}
        />

        <div className="space-y-3">
          {isAuditing ? (
            <div className="flex gap-3">
              <button
                type="button"
                onClick={handlePause}
                className="flex-1 py-3.5 px-6 rounded-xl font-semibold bg-amber-600 hover:bg-amber-500 transition text-white flex items-center justify-center gap-2 cursor-pointer"
              >
                <Pause className="h-4 w-4" />
                Pause ({auditedCount.toLocaleString()} / {targetCount.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={handleStop}
                className="py-3.5 px-5 rounded-xl font-semibold border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Square className="h-4 w-4 fill-current" />
                Stop
              </button>
            </div>
          ) : isPaused ? (
            <div className="flex gap-3">
              <button
                type="button"
                onClick={handleResume}
                className="flex-1 py-3.5 px-6 rounded-xl font-semibold bg-emerald-600 hover:bg-emerald-500 transition text-white flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                Resume Audit ({(targetCount - auditedCount).toLocaleString()} remaining)
              </button>
              <button
                type="button"
                onClick={handleStartAudit}
                className="py-3.5 px-5 rounded-xl font-semibold border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 cursor-pointer"
              >
                Restart
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleStartAudit}
              disabled={!archiveSummary || plannedCount === 0}
              className="w-full py-3.5 px-6 rounded-xl font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed transition text-white shadow-lg shadow-emerald-950/40 flex items-center justify-center gap-2 cursor-pointer"
            >
              {extractingStatus ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Preparing Archive...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  Start Batched Audit ({plannedCount.toLocaleString()}{" "}
                  {plannedCount === 1 ? "Tweet" : "Tweets"})
                </>
              )}
            </button>
          )}

          {apiError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{apiError}</span>
            </div>
          )}
        </div>

        {hasRun && (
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
        )}
      </main>
    </div>
  );
}
