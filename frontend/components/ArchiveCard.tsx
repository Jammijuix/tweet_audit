"use client";

import { useEffect, useState } from "react";
import { ChevronDown, FileArchive, X } from "lucide-react";
import { formatFileSize } from "@/lib/archivePreview";
import type { ArchiveSummary } from "@/lib/types";
import { CARD } from "@/lib/ui";
import { Collapse } from "./Collapse";

const INTRO_MS = 2200;

interface ArchiveCardProps {
  summary: ArchiveSummary;
  chosenCount: number; // tweets inside the chosen dates
  disabled: boolean;
  onClear: () => void;
}

/** Shows the counts briefly after upload, then closes. Hover, tap or press Enter to see them again. */
export function ArchiveCard({ summary, chosenCount, disabled, onClear }: ArchiveCardProps) {
  const [intro, setIntro] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = intro || hovered || pinned;

  useEffect(() => {
    const timer = window.setTimeout(() => setIntro(false), INTRO_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const details: Array<[string, string]> = [
    ["All posts", summary.originalCount.toLocaleString()],
    ["In your dates", chosenCount.toLocaleString()],
    ["Retweets", summary.retweetCount.toLocaleString()],
    ["Replies", summary.replyCount.toLocaleString()],
    [
      "Years",
      summary.earliestDateIso && summary.latestDateIso
        ? `${summary.earliestDateIso.slice(0, 4)}–${summary.latestDateIso.slice(0, 4)}`
        : "Unknown",
    ],
    ["Size", formatFileSize(summary.sourceSizeBytes)],
  ];

  return (
    <div
      className={CARD}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <div className="flex items-center gap-1 pr-1.5">
        <button
          type="button"
          onClick={() => {
            setIntro(false);
            setPinned((value) => !value);
          }}
          aria-expanded={open}
          className="flex-1 min-w-0 h-11 pl-3.5 flex items-center gap-2.5 text-left text-[15px] font-semibold cursor-pointer"
        >
          <FileArchive className="h-4 w-4 text-[var(--text-secondary)] shrink-0" strokeWidth={1.5} />
          <span className="truncate flex-1">{summary.sourceName}</span>
          <ChevronDown
            className={`h-4 w-4 text-[var(--text-muted)] shrink-0 transition-transform duration-300 ${open ? "rotate-180" : ""}`}
            strokeWidth={1.5}
          />
        </button>
        <button
          type="button"
          onClick={onClear}
          disabled={disabled}
          aria-label="Remove archive"
          title="Remove archive"
          className="h-9 w-9 rounded-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>
      </div>
      <Collapse open={open}>
        <dl className="mx-3.5 mb-3.5 pt-3 border-t border-[var(--hairline)] grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
          {details.map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-muted)]">{label}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </Collapse>
    </div>
  );
}
