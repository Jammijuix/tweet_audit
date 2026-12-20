"use client";

import React, { useRef, useState } from "react";
import {
  UploadCloud,
  FileArchive,
  X,
  AlertCircle,
  Calendar,
  MessageSquare,
  Repeat2,
  Loader2,
  Shield,
} from "lucide-react";
import { formatFileSize } from "@/lib/archivePreview";
import type { ArchiveSummary } from "@/lib/types";

interface UploadDropzoneProps {
  summary: ArchiveSummary | null;
  extractingStatus: string;
  error: string;
  disabled: boolean;
  onSelectFiles: (files: File[]) => void;
  onClearFile: () => void;
}

export function UploadDropzone({
  summary,
  extractingStatus,
  error,
  disabled,
  onSelectFiles,
  onClearFile,
}: UploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files ? Array.from(e.target.files) : [];
    if (chosen.length > 0) onSelectFiles(chosen);
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    const dropped = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
    if (dropped.length > 0) onSelectFiles(dropped);
  };

  return (
    <section className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 shadow-xl space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
            Step 1
          </span>
          <h2 className="text-base font-semibold text-white">
            Drop your Twitter/X <code className="font-mono text-emerald-300 text-sm">.zip</code> Archive or{" "}
            <code className="font-mono text-emerald-300 text-sm">tweets.js</code>
          </h2>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
          <Shield className="h-3.5 w-3.5 text-emerald-400" />
          10 GB+ ZIPs stay local; media is never uploaded
        </span>
      </div>

      {extractingStatus ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-8 text-center space-y-3">
          <Loader2 className="h-7 w-7 text-emerald-400 animate-spin mx-auto" />
          <p className="text-sm font-medium text-emerald-200">{extractingStatus}</p>
          <p className="text-xs text-slate-400">
            Reading only text tweet index entries—videos and photos are skipped completely.
          </p>
        </div>
      ) : !summary ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => !disabled && inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (!disabled && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          className={`group rounded-xl border-2 border-dashed p-8 text-center transition cursor-pointer ${
            isDragging
              ? "border-emerald-400 bg-emerald-500/10"
              : "border-slate-700/80 bg-slate-950/60 hover:border-emerald-500/60 hover:bg-slate-950"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".zip,.js,.json"
            multiple
            onChange={handleInputChange}
            className="hidden"
          />
          <div className="mx-auto mb-3 h-11 w-11 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-300 group-hover:text-emerald-400 group-hover:border-emerald-500/40 transition">
            <UploadCloud className="h-5 w-5" />
          </div>
          <p className="text-sm font-medium text-slate-200">
            Drop your entire <span className="text-emerald-300 font-mono">.zip</span> archive (no need to unzip!) or{" "}
            <span className="text-emerald-300 font-mono">tweets*.js</span>
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            Supports ZIP64 archives (10 GB+) and split files like{" "}
            <code className="text-slate-400">tweets-part1.js</code>,{" "}
            <code className="text-slate-400">tweets-part2.js</code>. Kept in tab memory only.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <FileArchive className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate">{summary.sourceName}</p>
                <p className="text-xs text-slate-400 truncate">
                  {formatFileSize(summary.sourceSizeBytes)} • Extracted{" "}
                  {summary.extractedFiles.join(", ")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClearFile}
              disabled={disabled}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-700 disabled:opacity-40 transition cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Replace
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-800/80">
            <div className="rounded-lg bg-slate-900/80 border border-slate-800/70 px-3 py-2">
              <p className="text-[11px] text-slate-400">Original Posts</p>
              <p className="text-sm font-bold text-emerald-300">
                {summary.originalCount.toLocaleString()}
              </p>
            </div>
            <div className="rounded-lg bg-slate-900/80 border border-slate-800/70 px-3 py-2">
              <p className="text-[11px] text-slate-400 flex items-center gap-1">
                <Repeat2 className="h-3 w-3" /> Retweets (skipped)
              </p>
              <p className="text-sm font-bold text-slate-200">
                {summary.retweetCount.toLocaleString()}
              </p>
            </div>
            <div className="rounded-lg bg-slate-900/80 border border-slate-800/70 px-3 py-2">
              <p className="text-[11px] text-slate-400 flex items-center gap-1">
                <MessageSquare className="h-3 w-3" /> Replies
              </p>
              <p className="text-sm font-bold text-slate-200">
                {summary.replyCount.toLocaleString()}
              </p>
            </div>
            <div className="rounded-lg bg-slate-900/80 border border-slate-800/70 px-3 py-2">
              <p className="text-[11px] text-slate-400 flex items-center gap-1">
                <Calendar className="h-3 w-3" /> Account Span
              </p>
              <p className="text-sm font-bold text-slate-200">
                {summary.earliestDateIso && summary.latestDateIso
                  ? `${summary.earliestDateIso.slice(0, 4)} – ${summary.latestDateIso.slice(0, 4)}`
                  : "Unknown"}
              </p>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
    </section>
  );
}
