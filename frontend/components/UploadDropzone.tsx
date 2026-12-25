"use client";

import React, { useRef, useState } from "react";
import { Upload, AlertCircle, Loader2 } from "lucide-react";
import type { ArchiveSummary } from "@/lib/types";
import { ArchiveCard } from "./ArchiveCard";

interface UploadDropzoneProps {
  summary: ArchiveSummary | null;
  chosenCount: number;
  extractingStatus: string;
  error: string;
  disabled: boolean;
  onSelectFiles: (files: File[]) => void;
  onClearFile: () => void;
}

export function UploadDropzone({
  summary,
  chosenCount,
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
      {extractingStatus ? (
        <div className="rounded-[24px] border border-[var(--hairline)] bg-[var(--surface-card)] p-5 text-center space-y-2">
          <Loader2 className="h-4 w-4 text-[var(--text-secondary)] animate-spin mx-auto" strokeWidth={1.5} />
          <p className="text-[15px] text-[var(--text-primary)]">{extractingStatus}</p>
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
          className={`rounded-[24px] border border-dashed p-5 text-center transition-colors duration-150 cursor-pointer ${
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
          <p className="text-[15px] font-semibold text-[var(--text-primary)]">
            Choose your X archive (.zip or tweets.js)
          </p>
          <p className="text-[13px] text-[var(--text-muted)] mt-1">
            Tweets are checked by AI but never saved on our server
          </p>
        </div>
      ) : (
        <ArchiveCard key={summary.archiveKey} summary={summary} chosenCount={chosenCount} disabled={disabled} onClear={onClearFile} />
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-[14px] border border-[var(--negative)]/25 bg-[var(--negative)]/10 px-3 py-2 text-[13px] text-[var(--text-primary)]">
          <AlertCircle className="h-4 w-4 text-[var(--negative)] shrink-0 mt-0.5" strokeWidth={1.5} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
