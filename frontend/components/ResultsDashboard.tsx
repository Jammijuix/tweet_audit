"use client";

import { useMemo, useState } from "react";
import {
  Download,
  ExternalLink,
  Search,
  Trash2,
  CheckCircle2,
  ShieldCheck,
  Filter,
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

const PAGE_SIZE = 50;

export function ResultsDashboard({
  totalAudited,
  totalTarget,
  isAuditing,
  isPaused,
  selectedPersona,
  tweets,
}: ResultsDashboardProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortOption>("confidence_desc");
  const [keptIds, setKeptIds] = useState<Set<string>>(() => new Set());
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());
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

  const toggleKeep = (id: string) => {
    setKeptIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleDeleted = (id: string) => {
    setDeletedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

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
    <section className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 shadow-xl space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-white">
            Flagged Tweets Only ({tweets.length.toLocaleString()})
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {isAuditing
              ? `Scanning batches... ${totalAudited.toLocaleString()} of ${totalTarget.toLocaleString()} evaluated (${progressPct}%)`
              : isPaused
                ? `Paused at ${totalAudited.toLocaleString()} of ${totalTarget.toLocaleString()} tweets.`
                : `Completed ${totalAudited.toLocaleString()} tweets. Only flagged posts are shown below.`}
          </p>
        </div>

        {tweets.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenNextOnX}
              disabled={pendingToDelete.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-40 disabled:cursor-not-allowed px-3.5 py-2 text-xs font-semibold text-rose-200 transition cursor-pointer"
            >
              Open Next on X ({pendingToDelete.length})
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleDownloadFullReportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Full Report CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadCleanupCsv}
              disabled={pendingToDelete.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Cleanup CSV ({pendingToDelete.length})
            </button>
          </div>
        )}
      </div>

      {/* Live Batch Progress Bar */}
      {(isAuditing || isPaused || totalTarget > 0) && (
        <div className="space-y-1.5">
          <div className="h-2 w-full rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-slate-400">
            <span>
              Audited: {totalAudited.toLocaleString()} / {totalTarget.toLocaleString()}
            </span>
            <span>
              Flagged: {tweets.length.toLocaleString()} • Deleted: {deletedIds.size.toLocaleString()} • Kept:{" "}
              {keptIds.size.toLocaleString()}
            </span>
          </div>
        </div>
      )}

      {/* Bulk-delete transparency note */}
      {tweets.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-xs text-slate-300 leading-relaxed">
          <span className="font-semibold text-white">Deleting multiple flagged posts: </span>
          Click <span className="text-rose-300 font-medium">Open on X</span> on any card (or{" "}
          <span className="text-rose-300 font-medium">Open Next on X</span>) to delete directly in your logged-in X session and click{" "}
          <span className="text-emerald-300 font-medium">Mark Deleted</span> to track progress. True 1-click server bulk deletion requires connecting X OAuth 2.0 (<code className="font-mono text-slate-400">DELETE /2/tweets/:id</code>, capped by X at 50 deletes per 15 minutes).
        </div>
      )}

      {tweets.length === 0 ? (
        !isAuditing && (
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 py-10 px-4 text-center space-y-2">
            <ShieldCheck className="h-8 w-8 text-emerald-400 mx-auto" />
            <p className="text-sm font-semibold text-white">No tweets flagged</p>
            <p className="text-xs text-slate-400">
              All {totalAudited.toLocaleString()} audited posts passed under this persona.
            </p>
          </div>
        )
      ) : (
        <>
          {/* Filter & Search Toolbar */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search flagged tweet text, reason, or category..."
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sort flagged tweets"
                className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
              >
                <option value="confidence_desc">Sort: Highest confidence</option>
                <option value="newest">Sort: Newest first</option>
                <option value="oldest">Sort: Oldest first</option>
              </select>
            </div>

            {categories.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-slate-500 inline-flex items-center gap-1 mr-1">
                  <Filter className="h-3 w-3" /> Category:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveCategory("all");
                    setPage(1);
                  }}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
                    activeCategory === "all"
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                      : "border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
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
                    className={`rounded-full px-2.5 py-1 text-xs font-medium border transition cursor-pointer ${
                      activeCategory === cat
                        ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                        : "border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {cat.replaceAll("_", " ")} ({count})
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Paginated Flagged Tweet Cards */}
          <div className="space-y-3">
            {pagedTweets.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-6">
                No flagged tweets match your current search or filter.
              </p>
            ) : (
              pagedTweets.map((tweet) => {
                const isKept = keptIds.has(tweet.id);
                const isDeleted = deletedIds.has(tweet.id);
                const confidencePct = Math.round((tweet.confidence ?? 0) * 100);
                return (
                  <article
                    key={tweet.id}
                    className={`rounded-xl border p-4 transition space-y-3 ${
                      isDeleted || isKept
                        ? "border-slate-800/60 bg-slate-950/40 opacity-65"
                        : "border-slate-800 bg-slate-950/90 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded-md bg-rose-500/15 border border-rose-500/30 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-300">
                          {(tweet.category || "flagged").replaceAll("_", " ")}
                        </span>
                        <span className="text-xs font-mono text-slate-400">
                          {confidencePct}% confidence
                        </span>
                        <span className="text-xs text-slate-500">
                          • {formatTweetDate(tweet.created_at)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={tweet.tweet_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2.5 py-1 text-xs font-medium text-rose-200 transition"
                        >
                          Open on X
                          <ExternalLink className="h-3 w-3" />
                        </a>

                        <button
                          type="button"
                          onClick={() => toggleDeleted(tweet.id)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                            isDeleted
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                              : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700"
                          }`}
                        >
                          {isDeleted ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              Deleted
                            </>
                          ) : (
                            <>
                              <Trash2 className="h-3.5 w-3.5" />
                              Mark Deleted
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => toggleKeep(tweet.id)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                            isKept
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                              : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {isKept ? "Keeping" : "Keep"}
                        </button>
                      </div>
                    </div>

                    <blockquote className="rounded-lg border-l-2 border-slate-700 bg-slate-900/60 px-3.5 py-2.5 text-sm text-slate-100 whitespace-pre-wrap break-words">
                      {tweet.text}
                    </blockquote>

                    <p className="text-xs text-slate-400 leading-relaxed">
                      <span className="font-semibold text-slate-200">Audit Rationale: </span>
                      {tweet.reason}
                    </p>
                  </article>
                );
              })
            )}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs text-slate-400">
              <span>
                Page {safePage} of {totalPages} ({filteredTweets.length.toLocaleString()} matches)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
