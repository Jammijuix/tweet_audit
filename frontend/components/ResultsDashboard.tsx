"use client";

import { useMemo, useState } from "react";
import { Check, Download, ExternalLink, FileText, Search, Undo2 } from "lucide-react";
import { formatTweetDate } from "@/lib/archivePreview";
import { categoryOf, categoryStyle, priorityOf } from "@/lib/categories";
import { downloadCsv, downloadReport } from "@/lib/exports";
import { PERSONAS, type FlaggedTweet, type PersonaId, type Priority, type SortOption } from "@/lib/types";
import { CARD, INPUT, SECONDARY_BUTTON, TITLE } from "@/lib/ui";

interface ResultsDashboardProps {
  totalAudited: number;
  totalTarget: number;
  isAuditing: boolean;
  isPaused: boolean;
  selectedPersona: PersonaId;
  tweets: FlaggedTweet[];
  deletedIds: Set<string>;
  keptIds: Set<string>;
  onToggleDeleted: (id: string) => void;
  onToggleKeep: (id: string) => void;
  statusNote?: string;
}

const PAGE_SIZE = 20;

type Tab = Priority | "handled";

const TABS: Array<{ id: Tab; label: string; look: string; empty: string }> = [
  { id: "high", label: "Delete first", look: "bg-[#ff7f66]", empty: "Nothing urgent here. That is good news" },
  { id: "medium", label: "Review", look: "bg-[#ffb400]", empty: "Nothing here" },
  { id: "low", label: "Optional", look: "bg-[#ccd6ff]", empty: "Nothing here" },
  { id: "handled", label: "Done", look: "bg-[#bfe8d9]", empty: "Tweets you delete or keep move here" },
];

export function ResultsDashboard({
  totalAudited,
  totalTarget,
  isAuditing,
  isPaused,
  selectedPersona,
  tweets,
  deletedIds,
  keptIds,
  onToggleDeleted,
  onToggleKeep,
  statusNote,
}: ResultsDashboardProps) {
  const [chosenTab, setChosenTab] = useState<Tab | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [chosenCategory, setChosenCategory] = useState("all");
  const [sortBy, setSortBy] = useState<SortOption>("confidence_desc");
  const [page, setPage] = useState(1);
  // The last tweet opened on X, so its "Deleted" button stands out when the user comes back.
  const [openedId, setOpenedId] = useState("");

  const byTab = useMemo(() => {
    const groups: Record<Tab, FlaggedTweet[]> = { high: [], medium: [], low: [], handled: [] };
    for (const t of tweets) {
      groups[deletedIds.has(t.id) || keptIds.has(t.id) ? "handled" : priorityOf(t)].push(t);
    }
    return groups;
  }, [tweets, deletedIds, keptIds]);

  const tab: Tab =
    chosenTab ?? (["high", "medium", "low"] as const).find((id) => byTab[id].length > 0) ?? "high";

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of byTab[tab]) counts.set(categoryOf(t), (counts.get(categoryOf(t)) ?? 0) + 1);
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [byTab, tab]);
  // A category can empty out as tweets are handled, so fall back to showing everything.
  const category = categories.some(([id]) => id === chosenCategory) ? chosenCategory : "all";

  const visible = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return byTab[tab]
      .filter(
        (t) =>
          (category === "all" || categoryOf(t) === category) &&
          (!q || t.text.toLowerCase().includes(q) || t.reason.toLowerCase().includes(q))
      )
      .sort((a, b) => {
        if (sortBy === "confidence_desc") return b.confidence - a.confidence;
        const diff = (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0);
        return sortBy === "newest" ? diff : -diff;
      });
  }, [byTab, tab, category, searchQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = visible.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pendingCount = tweets.length - byTab.handled.length;
  const progress = totalTarget > 0 ? Math.min(1, totalAudited / totalTarget) : 0;

  const toDelete = [...byTab.high, ...byTab.medium, ...byTab.low];
  const handleReport = () =>
    downloadReport(selectedPersona, PERSONAS.find((p) => p.id === selectedPersona)?.label ?? selectedPersona, [
      { title: "Delete first", color: "#dc2626", tweets: byTab.high },
      { title: "Review", color: "#f97316", tweets: byTab.medium },
      { title: "Optional", color: "#facc15", tweets: byTab.low },
      { title: "Already deleted", color: "#16a34a", tweets: tweets.filter((t) => deletedIds.has(t.id)) },
      {
        title: "Kept",
        color: "#737373",
        tweets: tweets.filter((t) => keptIds.has(t.id) && !deletedIds.has(t.id)),
      },
    ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className={TITLE}>Flagged tweets</h1>
          <p className="text-[15px] text-[var(--text-secondary)] tabular-nums mt-2">
            {isAuditing
              ? `${totalAudited.toLocaleString()} of ${totalTarget.toLocaleString()} checked${statusNote ? ` · ${statusNote}` : ""}`
              : isPaused
                ? `Paused at ${totalAudited.toLocaleString()} of ${totalTarget.toLocaleString()}`
                : totalTarget > 0
                  ? `${totalAudited.toLocaleString()} checked · ${pendingCount.toLocaleString()} left to handle`
                  : `${pendingCount.toLocaleString()} left to handle`}
          </p>
        </div>
        {tweets.length > 0 && (
          <div className="flex gap-2">
            <button
              type="button"
              title="The tweets you still need to delete, for Excel or Google Sheets"
              disabled={toDelete.length === 0}
              onClick={() => downloadCsv(selectedPersona, toDelete)}
              className={SECONDARY_BUTTON}
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
              CSV
            </button>
            <button
              type="button"
              title="Every flagged tweet on one page, with a link to delete each one"
              onClick={handleReport}
              className={SECONDARY_BUTTON}
            >
              <FileText className="h-3.5 w-3.5" strokeWidth={1.5} />
              Full report
            </button>
          </div>
        )}
      </div>

      {(isAuditing || isPaused) && (
        <div
          role="progressbar"
          aria-label="Audit progress"
          aria-valuenow={Math.round(progress * 100)}
          className="h-2 w-full rounded-full bg-[var(--surface-hover)] overflow-hidden"
        >
          <div
            className="h-full bg-[var(--accent-fill)] origin-left transition-transform duration-300"
            style={{ transform: `scaleX(${progress})` }}
          />
        </div>
      )}

      {tweets.length === 0 ? (
        <p className={`${CARD} py-10 px-6 text-center text-[16px] text-[var(--text-secondary)]`}>
          {isAuditing ? "Nothing flagged so far" : "Nothing was flagged. Your tweets look fine"}
        </p>
      ) : (
        <>
          <div role="tablist" aria-label="Priority" className="grid grid-cols-4 gap-1.5 sm:gap-3">
            {TABS.map(({ id, label, look }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => {
                  setChosenTab(id);
                  setPage(1);
                }}
                className={`flex flex-col items-start rounded-[20px] sm:rounded-[24px] px-3 sm:px-5 py-3 sm:py-4 text-left text-[#14204a] cursor-pointer transition-[box-shadow] duration-150 ${look} ${
                  tab === id ? "shadow-[0_0_0_3px_var(--surface-deep),0_0_0_6px_var(--text-primary)]" : ""
                }`}
              >
                <span className="block font-heading font-extrabold tracking-[-0.045em] text-[28px] sm:text-[44px] leading-none">
                  {byTab[id].length.toLocaleString()}
                </span>
                <span className="block text-[13px] sm:text-[16px] leading-tight font-semibold mt-1.5">{label}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-[1fr_auto_auto] gap-2">
            <div className="relative col-span-2 sm:col-span-1">
              <Search
                className="h-4 w-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.5}
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                aria-label="Search flagged tweets"
                placeholder="Search"
                className={`${INPUT} pl-10`}
              />
            </div>
            <select
              value={category}
              onChange={(e) => {
                setChosenCategory(e.target.value);
                setPage(1);
              }}
              aria-label="Type of problem"
              className={INPUT}
            >
              <option value="all">All types</option>
              {categories.map(([id, count]) => (
                <option key={id} value={id}>
                  {categoryStyle(id).label} ({count})
                </option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="Sort"
              className={INPUT}
            >
              <option value="confidence_desc">Most certain</option>
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
            </select>
          </div>

          <ul className="space-y-2">
            {paged.length === 0 && (
              <li className={`${CARD} py-10 px-6 text-center text-[15px] text-[var(--text-secondary)]`}>
                {searchQuery || category !== "all"
                  ? "No tweets match"
                  : TABS.find((item) => item.id === tab)?.empty}
              </li>
            )}
            {paged.map((tweet) => (
              <TweetRow
                key={tweet.id}
                tweet={tweet}
                status={deletedIds.has(tweet.id) ? "deleted" : keptIds.has(tweet.id) ? "kept" : "pending"}
                wasOpened={openedId === tweet.id}
                onOpen={() => setOpenedId(tweet.id)}
                onToggleDeleted={() => onToggleDeleted(tweet.id)}
                onToggleKeep={() => onToggleKeep(tweet.id)}
              />
            ))}
          </ul>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-[13px] text-[var(--text-secondary)] tabular-nums">
              <span>
                Page {safePage} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(safePage - 1)}
                  className={SECONDARY_BUTTON}
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(safePage + 1)}
                  className={SECONDARY_BUTTON}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface TweetRowProps {
  tweet: FlaggedTweet;
  status: "pending" | "deleted" | "kept";
  wasOpened: boolean;
  onOpen: () => void;
  onToggleDeleted: () => void;
  onToggleKeep: () => void;
}

function TweetRow({ tweet, status, wasOpened, onOpen, onToggleDeleted, onToggleKeep }: TweetRowProps) {
  const style = categoryStyle(categoryOf(tweet));
  return (
    <li className={`${CARD} p-5 space-y-3`}>
      <div className="flex items-center gap-2 text-[13px]">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${style.className}`}>{style.label}</span>
        <span className="text-[var(--text-muted)] tabular-nums">{formatTweetDate(tweet.created_at)}</span>
      </div>
      <p className="text-[18px] leading-[1.45] whitespace-pre-wrap break-words max-w-[70ch]">{tweet.text}</p>
      <p className="text-[15px] leading-[1.45] text-[var(--text-secondary)] max-w-[70ch]">{tweet.reason}</p>
      {status === "pending" ? (
        <div className="grid grid-cols-[auto_1fr_1fr] sm:flex gap-2 pt-0.5">
          <a
            href={tweet.tweet_url}
            target="_blank"
            rel="noreferrer"
            onClick={onOpen}
            className={`${SECONDARY_BUTTON} font-semibold whitespace-nowrap`}
          >
            Open on X
            <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
          </a>
          <button
            type="button"
            onClick={onToggleDeleted}
            className={
              wasOpened
                ? "min-h-11 px-4 rounded-full bg-[#bfe8d9] hover:bg-[#a9dcc9] text-[#14204a] text-[15px] font-bold cursor-pointer"
                : SECONDARY_BUTTON
            }
          >
            {wasOpened ? "I deleted it" : "Deleted"}
          </button>
          <button type="button" onClick={onToggleKeep} className={SECONDARY_BUTTON}>
            Keep
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-3 text-[15px] text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5" strokeWidth={1.5} />
            {status === "deleted" ? "Deleted" : "Kept"}
          </span>
          <button
            type="button"
            onClick={status === "deleted" ? onToggleDeleted : onToggleKeep}
            className="h-11 inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            Undo
          </button>
        </div>
      )}
    </li>
  );
}
