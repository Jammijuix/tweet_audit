"use client";

import { useMemo, useState } from "react";
import {
  Download,
  ExternalLink,
  Search,
  Check,
  ArrowUpRight,
} from "lucide-react";
import { formatTweetDate } from "@/lib/archivePreview";
import type { FlaggedTweet, PersonaId, SortOption } from "@/lib/types";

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

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const csvEscape = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
  const csvLines = [headers.join(","), ...rows.map((row) => row.map(csvEscape).join(","))];
  const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const PAGE_SIZE = 30;

function formatCategoryLabel(raw: string | null): string {
  const cleaned = (raw || "flagged").replaceAll("_", " ");
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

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
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortOption>("confidence_desc");
  const [page, setPage] = useState<number>(1);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tweets) {
      const cat = t.category || "uncategorized";
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [tweets]);

  const filteredTweets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = tweets.filter((t) => {
      const cat = t.category || "uncategorized";
      if (activeCategory !== "all" && cat !== activeCategory) return false;
      if (!q) return true;
      return (
        t.text.toLowerCase().includes(q) ||
        t.reason.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === "confidence_desc") return b.confidence - a.confidence;
      const timeA = Date.parse(a.created_at) || 0;
      const timeB = Date.parse(b.created_at) || 0;
      return sortBy === "newest" ? timeB - timeA : timeA - timeB;
    });
  }, [tweets, searchQuery, activeCategory, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredTweets.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedTweets = useMemo(
    () => filteredTweets.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredTweets, safePage]
  );

  const pendingToDelete = useMemo(
    () => tweets.filter((t) => !keptIds.has(t.id) && !deletedIds.has(t.id)),
    [tweets, keptIds, deletedIds]
  );

  const handleOpenNextOnX = () => {
    const next = pendingToDelete[0];
    if (!next) return;
    window.open(next.tweet_url, "_blank", "noopener,noreferrer");
  };

  const handleDownloadCleanupCsv = () => {
    if (pendingToDelete.length === 0) return;
    downloadCsvFile(
      `flagged_tweets_${selectedPersona}.csv`,
      ["tweet_url", "deleted"],
      pendingToDelete.map((t) => [t.tweet_url, "False"])
    );
  };

  const handleDownloadFullReportCsv = () => {
    if (tweets.length === 0) return;
    downloadCsvFile(
      `tweet_audit_report_${selectedPersona}.csv`,
      ["tweet_id", "tweet_url", "created_at", "category", "confidence", "reason", "tweet_text", "status"],
      tweets.map((t) => [
        t.id,
        t.tweet_url,
        t.created_at,
        t.category ?? "uncategorized",
        t.confidence,
        t.reason,
        t.text,
        deletedIds.has(t.id) ? "deleted" : keptIds.has(t.id) ? "kept" : "pending_delete",
      ])
    );
  };

  const progressPct = totalTarget > 0 ? Math.min(100, Math.round((totalAudited / totalTarget) * 100)) : 0;

  return (
    <div className="space-y-6">
      {/* Header row + actions */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-[var(--text-primary)]">
            Flagged posts
          </h1>
          <p className="text-[14px] text-[var(--text-secondary)] tabular-nums">
            {isAuditing
              ? `${totalAudited.toLocaleString()} of ${totalTarget.toLocaleString()} reviewed${statusNote ? ` · ${statusNote}` : ""}`
              : isPaused
                ? `Paused at ${totalAudited.toLocaleString()} of ${totalTarget.toLocaleString()}`
                : totalTarget > 0
                  ? `${totalAudited.toLocaleString()} reviewed · ${pendingToDelete.length.toLocaleString()} left to handle`
                  : `${tweets.length.toLocaleString()} saved in this browser`}
          </p>
        </div>

        {tweets.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenNextOnX}
              disabled={pendingToDelete.length === 0}
              className="h-9 px-3.5 rounded-[8px] border border-[var(--hairline-strong)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)] disabled:opacity-40 text-[13px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
            >
              Open next on X
              <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={handleDownloadCleanupCsv}
              disabled={pendingToDelete.length === 0}
              className="h-9 px-3.5 rounded-[8px] bg-[var(--accent-fill)] hover:bg-[var(--accent-fill-hover)] disabled:opacity-40 text-[13px] font-medium text-[var(--accent-ink)] inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadFullReportCsv}
              className="h-9 px-3 rounded-[8px] text-[13px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors duration-150 cursor-pointer"
            >
              Full report
            </button>
          </div>
        )}
      </div>

      {/* Stat row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="rounded-[12px] border border-[var(--hairline)] bg-[var(--surface-card)] px-5 py-4 space-y-2">
          <p className="text-xs text-[var(--text-muted)]">Flagged</p>
          <p className="text-[28px] leading-none font-medium text-[var(--text-primary)] tabular-nums">
            {tweets.length.toLocaleString()}
          </p>
        </div>
        <div className="rounded-[12px] border border-[var(--hairline)] bg-[var(--surface-card)] px-5 py-4 space-y-2">
          <p className="text-xs text-[var(--text-muted)]">Pending</p>
          <p className="text-[28px] leading-none font-medium text-[var(--text-primary)] tabular-nums">
            {pendingToDelete.length.toLocaleString()}
          </p>
        </div>
        <div className="rounded-[12px] border border-[var(--hairline)] bg-[var(--surface-card)] px-5 py-4 space-y-2">
          <p className="text-xs text-[var(--text-muted)]">Deleted</p>
          <p className="text-[28px] leading-none font-medium text-[var(--positive)] tabular-nums">
            {deletedIds.size.toLocaleString()}
          </p>
        </div>
        <div className="rounded-[12px] border border-[var(--hairline)] bg-[var(--surface-card)] px-5 py-4 space-y-2">
          <p className="text-xs text-[var(--text-muted)]">Kept</p>
          <p className="text-[28px] leading-none font-medium text-[var(--text-secondary)] tabular-nums">
            {keptIds.size.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Progress strip */}
      {(isAuditing || isPaused || totalTarget > 0) && (
        <div className="space-y-2">
          <div className="h-1 w-full rounded-full bg-[var(--surface-raised)] overflow-hidden">
            <div
              className="h-full bg-[var(--accent-fill)] origin-left transition-transform duration-300"
              style={{ transform: `scaleX(${progressPct / 100})` }}
            />
          </div>
          <div className="flex justify-between text-xs font-mono text-[var(--text-muted)] tabular-nums">
            <span>{progressPct}% complete</span>
            <span>
              {totalAudited.toLocaleString()} / {totalTarget.toLocaleString()}
            </span>
          </div>
        </div>
      )}

      {tweets.length === 0 ? (
        !isAuditing && (
          <div className="rounded-[12px] border border-[var(--hairline)] bg-[var(--surface-card)] py-16 px-6 text-center space-y-1.5">
            <p className="text-[15px] font-medium text-[var(--text-primary)]">No flagged posts</p>
            <p className="text-[13px] text-[var(--text-muted)]">
              Every reviewed tweet passed under this persona
            </p>
          </div>
        )
      ) : (
        <div className="space-y-4">
          {/* Filter toolbar */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search
                className="h-4 w-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search"
                className="w-full h-9 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] pl-9 pr-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--hairline-strong)]"
              />
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              aria-label="Sort flagged posts"
              className="h-9 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] px-3 text-[13px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--hairline-strong)] cursor-pointer"
            >
              <option value="confidence_desc">Highest confidence</option>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </div>

          {categories.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setActiveCategory("all");
                  setPage(1);
                }}
                className={`h-7 px-3 rounded-[6px] text-xs transition-colors duration-150 cursor-pointer tabular-nums ${
                  activeCategory === "all"
                    ? "bg-[var(--surface-raised)] text-[var(--text-primary)] font-medium"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-card)]"
                }`}
              >
                All ({tweets.length})
              </button>
              {categories.map(([cat, count]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setActiveCategory(cat);
                    setPage(1);
                  }}
                  className={`h-7 px-3 rounded-[6px] text-xs transition-colors duration-150 cursor-pointer tabular-nums ${
                    activeCategory === cat
                      ? "bg-[var(--surface-raised)] text-[var(--text-primary)] font-medium"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-card)]"
                  }`}
                >
                  {formatCategoryLabel(cat)} ({count})
                </button>
              ))}
            </div>
          )}

          {/* Spacious editorial review list */}
          <div className="rounded-[12px] border border-[var(--hairline)] bg-[var(--surface-card)] divide-y divide-[var(--hairline)]">
            {pagedTweets.length === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)] text-center py-12">
                No flagged posts match your filter
              </p>
            ) : (
              pagedTweets.map((tweet) => {
                const isKept = keptIds.has(tweet.id);
                const isDeleted = deletedIds.has(tweet.id);
                const confidencePct = Math.round((tweet.confidence ?? 0) * 100);
                return (
                  <article
                    key={tweet.id}
                    className={`p-6 transition-opacity duration-150 space-y-4 ${
                      isDeleted || isKept ? "opacity-50" : "opacity-100"
                    }`}
                  >
                    {/* Meta row */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)] font-medium">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isDeleted
                                ? "bg-[var(--positive)]"
                                : isKept
                                  ? "bg-[var(--text-muted)]"
                                  : "bg-[var(--negative)]"
                            }`}
                          />
                          {formatCategoryLabel(tweet.category)}
                        </span>
                        <span className="font-mono text-[var(--text-muted)] tabular-nums">
                          {confidencePct}%
                        </span>
                        <span className="font-mono text-[var(--text-muted)] tabular-nums">
                          {formatTweetDate(tweet.created_at)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onToggleKeep(tweet.id)}
                          className={`h-8 px-3 rounded-[8px] text-xs transition-colors duration-150 cursor-pointer ${
                            isKept
                              ? "bg-[var(--surface-raised)] text-[var(--text-primary)] font-medium"
                              : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-raised)]"
                          }`}
                        >
                          {isKept ? "Kept" : "Keep"}
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleDeleted(tweet.id)}
                          className={`h-8 px-3 rounded-[8px] border text-xs inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
                            isDeleted
                              ? "border-[var(--positive)]/30 bg-[var(--positive)]/10 text-[var(--positive)] font-medium"
                              : "border-[var(--hairline)] bg-[var(--surface-page)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--hairline-strong)]"
                          }`}
                        >
                          {isDeleted && <Check className="h-3.5 w-3.5" strokeWidth={1.5} />}
                          {isDeleted ? "Deleted" : "Mark deleted"}
                        </button>

                        <a
                          href={tweet.tweet_url}
                          target="_blank"
                          rel="noreferrer"
                          className="h-8 px-3 rounded-[8px] border border-[var(--hairline-strong)] bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors duration-150"
                        >
                          Open on X
                          <ExternalLink className="h-3 w-3 text-[var(--text-secondary)]" strokeWidth={1.5} />
                        </a>
                      </div>
                    </div>

                    {/* Tweet body */}
                    <p className="text-[15px] leading-[1.6] text-[var(--text-primary)] max-w-[68ch] whitespace-pre-wrap break-words">
                      {tweet.text}
                    </p>

                    {/* Rationale */}
                    <p className="text-[13px] leading-[1.5] text-[var(--text-secondary)] max-w-[68ch]">
                      {tweet.reason}
                    </p>
                  </article>
                );
              })
            )}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-[var(--text-muted)] tabular-nums">
              <span>
                Page {safePage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-3 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-8 px-3 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
