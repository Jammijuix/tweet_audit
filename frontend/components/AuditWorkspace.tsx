"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Play, Pause, Square, AlertCircle } from "lucide-react";
import { AdminView } from "@/components/AdminView";
import { HeaderBar, type View } from "@/components/HeaderBar";
import { HistoryView } from "@/components/HistoryView";
import { ProfileView } from "@/components/ProfileView";
import { SeenBeforeNotice } from "@/components/SeenBeforeNotice";
import { useConfirm } from "@/components/useConfirm";
import { UploadDropzone } from "@/components/UploadDropzone";
import { AuditConfigPanel } from "@/components/AuditConfigPanel";
import { ResultsDashboard } from "@/components/ResultsDashboard";
import { loadArchiveFromFiles } from "@/lib/archivePreview";
import {
  clearPersonaState,
  deleteSavedResults,
  createEmptyPersonaState,
  findSavedKeys,
  loadPersonaState,
  restoreSavedResults,
  savePersonaState,
  type SavedKeys,
} from "@/lib/auditState";
import { apiJson, type Me, type ScanSummary } from "@/lib/api";
import {
  forgetWish,
  labelOf,
  loadCurrentWish,
  loadWish,
  personaOf,
  resultsIdFor,
  saveCurrentWish,
  type CustomWish,
} from "@/lib/custom";
import { streamAudit } from "@/lib/auditStream";
import { removeScanLinks, saveScanLink, type ScanLink } from "@/lib/scanLinks";
import { CARD, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/lib/ui";
import {
  STREAM_CHUNK_SIZE,
  type ArchiveSummary,
  type FlaggedTweet,
  type ParsedTweet,
  type PersonaId,
  type ResultsId,
  type ThemeMode,
} from "@/lib/types";

const BARE_TCO_REGEX = /^(?:https?:\/\/t\.co\/\S+\s*)+$/i;
const UI_REFRESH_MS = 400;
const SAVE_INTERVAL_MS = 10_000;
const THEME_STORAGE_KEY = "tweetaudit_theme";
const LAST_PERSONA_KEY = "tweetaudit_last_persona";
const LAST_USERNAME_KEY = "tweetaudit_last_username";

function applyThemeClass(mode: ThemeMode) {
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = mode === "dark" || (mode === "system" && prefersDark);
  document.documentElement.classList.toggle("dark", isDark);
}

interface AuditWorkspaceProps {
  me: Me;
  onChangeMe: (me: Me | null) => void;
  onRefreshMe: () => Promise<void>;
}

export function AuditWorkspace({ me, onChangeMe, onRefreshMe }: AuditWorkspaceProps) {
  const [view, setView] = useState<View>("audit");
  // Results opened from history, without loading the archive again.
  const [confirm, confirmDialog] = useConfirm();
  const [openedArchiveKey, setOpenedArchiveKey] = useState<string>("");
  // Where earlier results for the loaded file are saved, when it was checked before.
  const [savedKeys, setSavedKeys] = useState<SavedKeys>({});
  const [justUploaded, setJustUploaded] = useState<boolean>(false);
  // Goes up to read saved results again, even when the archive and persona stay the same.
  const [reloadCount, setReloadCount] = useState<number>(0);
  const [showSetup, setShowSetup] = useState<boolean>(true); // shrinks to one line once a scan starts
  const [isPanelOpen, setIsPanelOpen] = useState<boolean>(true);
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
  const [wish, setWish] = useState<CustomWish | null>(null); // for the Custom option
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

  const scanIdRef = useRef<number>(0);
  const runQueueRef = useRef<ParsedTweet[]>([]);
  // IDs finished in the current run; batches complete out of order, so an index is not enough.
  const runDoneRef = useRef<Set<string>>(new Set());
  const pauseRequestedRef = useRef<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);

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
        savedPersona === "clumsy_takes" ||
        savedPersona === "custom"
      ) {
        setSelectedPersona(savedPersona);
      }
      setWish(loadCurrentWish());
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

  const handleChangeWish = (next: CustomWish) => {
    setWish(next);
    saveCurrentWish(next);
  };

  /** Shows a set of saved results, bringing back the custom wish it was made with. */
  const handleSelectResults = (id: ResultsId) => {
    const savedWish = loadWish(id);
    if (savedWish) handleChangeWish(savedWish);
    handleSelectPersona(personaOf(id));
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
      persona: ResultsId,
      nextAudited: Set<string>,
      nextFlagged: FlaggedTweet[],
      nextDeleted: Set<string>,
      nextKept: Set<string>
    ) => {
      if (!archiveKey) return;
      void savePersonaState({
        archiveKey,
        persona,
        auditedIds: Array.from(nextAudited),
        flaggedTweets: nextFlagged,
        deletedIds: Array.from(nextDeleted),
        keptIds: Array.from(nextKept),
        updatedAt: new Date().toISOString(),
      }).then((saved) => {
        if (!saved) setApiError("This browser could not save your progress. Export your results before closing the page");
      });
    },
    []
  );

  const resultsId = resultsIdFor(selectedPersona, wish);
  const needsWish = selectedPersona === "custom" && !wish;
  const activeArchiveKey = archiveSummary
    ? (savedKeys[resultsId] ?? archiveSummary.archiveKey)
    : openedArchiveKey;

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
      const saved = await loadPersonaState(activeArchiveKey, resultsId);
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
  }, [activeArchiveKey, resultsId, reloadCount]);

  const tweetsInRange = useMemo(() => {
    const { earliestDateIso, latestDateIso } = archiveSummary ?? {};
    // Tweets without a date can only belong to the whole archive.
    if (!startDate || !endDate || (startDate === earliestDateIso && endDate === latestDateIso)) return originalTweets;
    const startMs = Date.parse(`${startDate}T00:00:00`);
    const endMs = Date.parse(`${endDate}T23:59:59.999`);
    return originalTweets.filter((t) => t.timestampMs > 0 && t.timestampMs >= startMs && t.timestampMs <= endMs);
  }, [originalTweets, archiveSummary, startDate, endDate]);

  const filteredTweetsInRange = useMemo(
    () => (skipLinkOnly ? tweetsInRange.filter((t) => !BARE_TCO_REGEX.test(t.full_text.trim())) : tweetsInRange),
    [tweetsInRange, skipLinkOnly]
  );

  const remainingTweetsToAudit = useMemo(() => {
    if (!skipAlreadyAudited) return filteredTweetsInRange;
    return filteredTweetsInRange.filter((t) => !auditedIds.has(t.id));
  }, [filteredTweetsInRange, skipAlreadyAudited, auditedIds]);

  const handleSelectFiles = async (files: File[]) => {
    setFileError("");
    setApiError("");

    try {
      const loaded = await loadArchiveFromFiles(files, (msg) => setExtractingStatus(msg));
      const found = await findSavedKeys(loaded.originalTweets, loaded.summary.archiveKey).catch(() => ({}));
      setArchiveSummary(loaded.summary);
      setSavedKeys(found);
      setJustUploaded(true);
      setSkipAlreadyAudited(true);
      setReloadCount((n) => n + 1);
      // Kept closed for a file checked before, so on a phone the earlier results are in view.
      setShowSetup(Object.keys(found).length === 0);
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
    abortControllerRef.current = null;
    pauseRequestedRef.current = false;
    runQueueRef.current = [];
    runDoneRef.current = new Set();

    setArchiveSummary(null);
    setSavedKeys({});
    setJustUploaded(false);
    setOpenedArchiveKey("");
    setShowSetup(true);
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

  const handleResetSavedHistory = async () => {
    const sure = await confirm({
      title: "Clear and start over?",
      text:
        "The next scan will check every tweet again and use up your allowance. " +
        "You can still open the old results from History.",
      confirmLabel: "Clear",
    });
    if (!sure) return;
    try {
      await clearPersonaState(activeArchiveKey, resultsId);
    } catch {
      setApiError("This browser could not start over. Your saved results were not changed");
      return;
    }
    setIsPanelOpen(true);
    setShowSetup(true);
    const empty = createEmptyPersonaState(activeArchiveKey, resultsId);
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
      persistCurrentState(activeArchiveKey, resultsId, auditedIdsRef.current, flaggedTweetsRef.current, next, keptIdsRef.current);
      return next;
    });
  };

  const handleToggleKeep = (id: string) => {
    setKeptIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      persistCurrentState(activeArchiveKey, resultsId, auditedIdsRef.current, flaggedTweetsRef.current, deletedIdsRef.current, next);
      return next;
    });
  };

  const runAudit = async () => {
    setIsAuditing(true);
    setIsPaused(false);
    setHasRun(true);
    setApiError("");
    pauseRequestedRef.current = false;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const queue = runQueueRef.current;
    const done = runDoneRef.current;
    const pending = queue.filter((t) => !done.has(t.id));
    const doneAtStart = done.size;
    const startedAt = Date.now();

    // Collected here and copied to React state on a timer, so 100k+ tweets stay responsive.
    const audited = new Set(auditedIdsRef.current);
    const flagged = new Map(flaggedTweetsRef.current.map((t) => [t.id, t]));
    let flaggedChanged = false;
    let lastRefresh = 0;
    let lastSave = startedAt;
    let failedCount = 0;
    let lastFailure = "";

    const refreshProgress = () => {
      lastRefresh = Date.now();
      setAuditedCount(done.size);
      if (flaggedChanged) {
        setFlaggedTweets(Array.from(flagged.values()));
        flaggedChanged = false;
      }
      const elapsedSec = Math.max(1, (lastRefresh - startedAt) / 1000);
      const ratePerMin = Math.round(((done.size - doneAtStart) / elapsedSec) * 60);
      const remaining = queue.length - done.size;
      setStatusNote(
        ratePerMin > 0
          ? `${ratePerMin.toLocaleString()}/min${remaining > 0 ? `, ~${Math.ceil(remaining / ratePerMin)}m left` : ""}`
          : ""
      );
    };

    const saveProgress = () => {
      lastSave = Date.now();
      const flaggedList = Array.from(flagged.values());
      const auditedCopy = new Set(audited);
      auditedIdsRef.current = auditedCopy;
      flaggedTweetsRef.current = flaggedList;
      setAuditedIds(auditedCopy);
      persistCurrentState(
        activeArchiveKey,
        resultsId,
        auditedCopy,
        flaggedList,
        deletedIdsRef.current,
        keptIdsRef.current
      );
    };

    try {
      for (let i = 0; i < pending.length; i += STREAM_CHUNK_SIZE) {
        await streamAudit({
          scanId: scanIdRef.current,
          persona: selectedPersona,
          custom: selectedPersona === "custom" ? wish?.rules : undefined,
          username: username.trim() || "i/web",
          tweets: pending.slice(i, i + STREAM_CHUNK_SIZE),
          signal: controller.signal,
          onBatch: (event) => {
            if (controller.signal.aborted) return;
            for (const id of event.audited_ids) {
              audited.add(id);
              done.add(id);
              // Checked again and no longer flagged, for example after a profile change.
              if (flagged.delete(id)) flaggedChanged = true;
            }
            for (const tweet of event.flagged_tweets) flagged.set(tweet.id, tweet);
            if (event.flagged_tweets.length > 0) flaggedChanged = true;
            failedCount += event.failed_count;
            if (event.error) lastFailure = event.error;

            const now = Date.now();
            if (now - lastRefresh >= UI_REFRESH_MS) refreshProgress();
            if (now - lastSave >= SAVE_INTERVAL_MS) saveProgress();
          },
        });
      }
      if (failedCount > 0) {
        setApiError(
          `${failedCount.toLocaleString()} tweets could not be checked. Resume to try them again. Last error: ${lastFailure}`
        );
        setIsPaused(true);
      }
    } catch (err: unknown) {
      if (controller.signal.aborted) {
        setIsPaused(pauseRequestedRef.current && done.size < queue.length);
      } else {
        setApiError(err instanceof Error ? err.message : String(err));
        setIsPaused(done.size < queue.length);
      }
    } finally {
      // A cleared session or newer run owns the state now, so leave it alone.
      if (abortControllerRef.current === controller) {
        refreshProgress();
        saveProgress();
        abortControllerRef.current = null;
        setIsAuditing(false);
        void onRefreshMe();
      }
    }
  };

  const plannedCount = Math.min(
    sampleLimit || Infinity,
    me.tweets_left ?? Infinity,
    remainingTweetsToAudit.length
  );

  const handleStartAudit = async () => {
    if (remainingTweetsToAudit.length === 0) {
      setFileError(
        filteredTweetsInRange.length > 0
          ? "Every tweet in this range is already audited"
          : "No original tweets found in this date range"
      );
      return;
    }

    const queue = remainingTweetsToAudit.slice(0, plannedCount);
    if (queue.length === 0) {
      setFileError("You have used all the tweets in your test allowance");
      return;
    }

    setIsAuditing(true);
    const starting = new AbortController();
    abortControllerRef.current = starting;
    // Ask the browser not to throw saved results away when it runs low on space.
    void navigator.storage?.persist?.().catch(() => false);
    try {
      const scan = await apiJson<ScanSummary>("/api/scans", "POST", {
        persona: selectedPersona,
        planned: queue.length,
        range_start: startDate,
        range_end: endDate,
      });
      scanIdRef.current = scan.id;
      saveScanLink(scan.id, { archiveKey: activeArchiveKey, persona: resultsId });
    } catch (err: unknown) {
      setApiError(err instanceof Error ? err.message : String(err));
      setIsAuditing(false);
      return;
    }
    if (starting.signal.aborted) {
      setIsAuditing(false);
      return;
    }
    setShowSetup(false);
    setJustUploaded(false);

    runQueueRef.current = queue;
    runDoneRef.current = new Set();
    setAuditedCount(0);
    setTargetCount(queue.length);
    setStatusNote("");

    await runAudit();
  };

  const handlePause = () => {
    pauseRequestedRef.current = true;
    abortControllerRef.current?.abort();
  };

  const handleResume = async () => {
    if (runDoneRef.current.size < runQueueRef.current.length) {
      await runAudit();
    }
  };

  const handleStop = () => {
    pauseRequestedRef.current = false;
    abortControllerRef.current?.abort();
    setIsPaused(false);
  };

  const handleScansDeleted = async (scanIds: number[]) => {
    for (const link of removeScanLinks(scanIds)) {
      await deleteSavedResults(link.archiveKey, link.persona);
      if (link.persona !== resultsId) forgetWish(link.persona);
      setSavedKeys((current) =>
        current[link.persona] === link.archiveKey ? { ...current, [link.persona]: undefined } : current
      );
      if (link.archiveKey === activeArchiveKey && link.persona === resultsId) {
        // These results are on screen, so clear them there too.
        runQueueRef.current = [];
        runDoneRef.current = new Set();
        setReloadCount((n) => n + 1);
      }
    }
  };

  const handleOpenScan = async (link: ScanLink): Promise<boolean> => {
    if (!(await restoreSavedResults(link.archiveKey, link.persona))) return false;
    if (archiveSummary && (savedKeys[link.persona] ?? archiveSummary.archiveKey) !== link.archiveKey) {
      handleClearSession();
    }
    setOpenedArchiveKey(link.archiveKey);
    handleSelectResults(link.persona);
    setReloadCount((n) => n + 1);
    setShowSetup(false);
    setView("audit");
    return true;
  };

  const uncheckedCount = useMemo(
    () => filteredTweetsInRange.filter((t) => !auditedIds.has(t.id)).length,
    [filteredTweetsInRange, auditedIds]
  );
  const otherResults = (Object.keys(savedKeys) as ResultsId[]).find(
    (id) => id !== resultsId && savedKeys[id] && (personaOf(id) !== "custom" || loadWish(id))
  );

  const limitedByAllowance =
    me.tweets_left !== null &&
    me.tweets_left < Math.min(sampleLimit || Infinity, remainingTweetsToAudit.length);

  const scanButtons = isAuditing ? (
              <div className="flex gap-2">
                <button type="button" onClick={handlePause} className={`${SECONDARY_BUTTON} flex-1`}>
                  <Pause className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Pause
                </button>
                <button type="button" onClick={handleStop} className={SECONDARY_BUTTON}>
                  <Square className="h-3 w-3 fill-current" strokeWidth={1.5} />
                  Stop
                </button>
              </div>
            ) : isPaused ? (
              <div className="flex gap-2">
                <button type="button" onClick={handleResume} className={`${PRIMARY_BUTTON} flex-1`}>
                  <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.5} />
                  Resume ({(targetCount - auditedCount).toLocaleString()})
                </button>
                <button type="button" onClick={handleStartAudit} className={SECONDARY_BUTTON}>
                  Restart
                </button>
              </div>
            ) : (
                              <button
                  type="button"
                  onClick={handleStartAudit}
                  disabled={!archiveSummary || plannedCount === 0 || needsWish}
                  className={`${PRIMARY_BUTTON} w-full`}
                >
                  {extractingStatus ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
                  ) : (
                    <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.5} />
                  )}
                  {!archiveSummary
                    ? "Check my tweets"
                    : needsWish
                      ? "Say what you want first"
                    : filteredTweetsInRange.length === 0
                      ? "No tweets to check"
                    : remainingTweetsToAudit.length === 0
                      ? "Every tweet is checked"
                      : `Check ${plannedCount.toLocaleString()} ${plannedCount === 1 ? "tweet" : "tweets"}`}
                </button>
            );

  return (
    <div className="min-h-dvh flex flex-col">
      {confirmDialog}
      <HeaderBar
        view={view}
        isAdmin={me.is_admin}
        needsCredit={Boolean(me.needs_credit)}
        themeMode={themeMode}
        isPanelOpen={isPanelOpen}
        onTogglePanel={() => setIsPanelOpen((open) => !open)}
        onChangeView={setView}
        onChangeTheme={handleChangeTheme}
      />

      <div className="flex-1 max-w-[1200px] w-full mx-auto px-3 sm:px-5 py-4 sm:py-6">
        {view === "history" && (
          <HistoryView isAuditing={isAuditing} onOpen={handleOpenScan} onDeleted={handleScansDeleted} />
        )}
        {view === "profile" && <ProfileView me={me} isAuditing={isAuditing} onChangeMe={onChangeMe} />}
        {view === "admin" && me.is_admin && <AdminView onRefreshMe={onRefreshMe} />}

        {/* Stays mounted so a running audit survives a look at another page */}
        <div
          className={`grid-cols-1 gap-4 lg:gap-6 items-start ${view === "audit" ? "grid" : "hidden"} ${
            isPanelOpen ? "lg:grid-cols-[300px_minmax(0,1fr)]" : ""
          }`}
        >
          <aside className={`space-y-3 lg:sticky lg:top-[72px] ${isPanelOpen ? "" : "hidden"}`}>
              <UploadDropzone
                summary={archiveSummary}
                chosenCount={tweetsInRange.length}
                extractingStatus={extractingStatus}
                error={fileError}
                disabled={isAuditing}
                onSelectFiles={handleSelectFiles}
                onClearFile={handleClearSession}
              />
              <AuditConfigPanel
                open={showSetup}
                onToggleOpen={() => setShowSetup((open) => !open)}
                about={me.about}
                onEditProfile={() => setView("profile")}
                selectedPersona={selectedPersona}
                onSelectPersona={handleSelectPersona}
                wish={wish}
                onChangeWish={handleChangeWish}
                voiceAvailable={me.voice_available}
                startDate={startDate}
                endDate={endDate}
                earliestDate={archiveSummary?.earliestDateIso ?? null}
                latestDate={archiveSummary?.latestDateIso ?? null}
                onChangeDateRange={(s, e) => {
                  setStartDate(s);
                  setEndDate(e);
                }}
                rangeTotal={tweetsInRange.length}
                linkOnlyCount={tweetsInRange.length - filteredTweetsInRange.length}
                alreadyCheckedCount={filteredTweetsInRange.length - remainingTweetsToAudit.length}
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
            {scanButtons}
            {limitedByAllowance && !isAuditing && (
              <p className="text-xs text-[var(--text-secondary)]">
                You have {me.tweets_left?.toLocaleString()} tweets left in your test allowance
              </p>
            )}
          </aside>

          <main className={`min-w-0 space-y-4 ${isPanelOpen ? "" : "w-full max-w-[860px] mx-auto"}`}>
            {/* With the panel hidden, a running scan can still be paused */}
            {!isPanelOpen && (isAuditing || isPaused) && <div className="sm:max-w-[320px]">{scanButtons}</div>}
            {apiError && (
              <div
                role="alert"
                className="rounded-[12px] border border-[var(--negative)]/25 bg-[var(--negative)]/10 px-4 py-3 text-[13px] flex items-start gap-2.5"
              >
                <AlertCircle className="h-4 w-4 text-[var(--negative)] shrink-0 mt-0.5" strokeWidth={1.5} />
                <span className="break-words min-w-0">{apiError}</span>
              </div>
            )}

            {archiveSummary && justUploaded && !isAuditing && (auditedIds.size > 0 || otherResults) && (
              <SeenBeforeNotice
                hasResults={auditedIds.size > 0}
                uncheckedCount={uncheckedCount}
                plannedCount={plannedCount}
                otherLabel={otherResults && labelOf(otherResults)}
                onCheck={isPanelOpen ? undefined : handleStartAudit}
                onClear={handleResetSavedHistory}
                onSeeOther={() => otherResults && handleSelectResults(otherResults)}
              />
            )}

            {hasRun ? (
              <ResultsDashboard
                key={`${activeArchiveKey}_${resultsId}`}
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
              <div className={`${CARD} p-5 sm:p-6 space-y-3`}>
                <h1 className="text-[20px] leading-tight font-medium tracking-[-0.02em]">How it works</h1>
                <ol className="list-decimal pl-5 space-y-1.5 text-[14px] leading-[1.5] text-[var(--text-secondary)]">
                  <li>In X, go to Settings, Your account, then Download an archive of your data</li>
                  <li>Choose the .zip here. Photos and videos never leave your device</li>
                  <li>Start with the tweets marked Delete first. Open each one on X and delete it</li>
                </ol>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
