"use client";

import React, { useRef, useState } from "react";
import { Upload, FileArchive, X, AlertCircle, Loader2 } from "lucide-react";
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
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-[13px] font-medium text-[var(--text-primary)]">Archive</h2>
        <span className="text-xs text-[var(--text-muted)]">Media skipped locally</span>
      </div>

      {extractingStatus ? (
        <div className="rounded-[12px] border border-[var(--hairline)] bg-[var(--surface-card)] p-5 text-center space-y-2">
          <Loader2 className="h-4 w-4 text-[var(--text-secondary)] animate-spin mx-auto" strokeWidth={1.5} />
          <p className="text-[13px] text-[var(--text-primary)]">{extractingStatus}</p>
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
          className={`rounded-[12px] border border-dashed p-5 text-center transition-colors duration-150 cursor-pointer ${
            isDragging
              ? "border-[var(--hairline-strong)] bg-[var(--surface-raised)]"
              : "border-[var(--hairline-strong)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)]"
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
          <Upload className="h-4 w-4 text-[var(--text-muted)] mx-auto mb-2" strokeWidth={1.5} />
          <p className="text-[13px] font-medium text-[var(--text-primary)]">
            Drop X archive (.zip or tweets.js)
          </p>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Nothing is uploaded or saved on a server
          </p>
        </div>
      ) : (
        <div className="rounded-[12px] border border-[var(--hairline)] bg-[var(--surface-card)] p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <FileArchive className="h-4 w-4 text-[var(--text-secondary)] shrink-0 mt-0.5" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                  {summary.sourceName}
                </p>
                <p className="text-xs font-mono text-[var(--text-muted)] tabular-nums mt-0.5">
                  {formatFileSize(summary.sourceSizeBytes)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClearFile}
              disabled={disabled}
              aria-label="Replace archive"
              className="h-7 w-7 rounded-[6px] hover:bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center justify-center disabled:opacity-40 transition-colors duration-150 cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-3 border-t border-[var(--hairline)] text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Posts</span>
              <span className="font-mono text-[var(--text-primary)] tabular-nums">
                {summary.originalCount.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Retweets</span>
              <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                {summary.retweetCount.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Replies</span>
              <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                {summary.replyCount.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Years</span>
              <span className="font-mono text-[var(--text-primary)] tabular-nums">
                {summary.earliestDateIso && summary.latestDateIso
                  ? `${summary.earliestDateIso.slice(0, 4)}–${summary.latestDateIso.slice(0, 4)}`
                  : "—"}
              </span>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-[8px] border border-[var(--negative)]/25 bg-[var(--negative)]/10 px-3 py-2 text-xs text-[var(--text-primary)]">
          <AlertCircle className="h-4 w-4 text-[var(--negative)] shrink-0 mt-0.5" strokeWidth={1.5} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
