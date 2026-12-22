"use client";

import { useEffect, useState } from "react";
import { apiJson, type ScanSummary } from "@/lib/api";
import { formatTweetDate } from "@/lib/archivePreview";
import { loadScanLink, type ScanLink } from "@/lib/scanLinks";
import { PERSONAS } from "@/lib/types";
import { CARD, SECONDARY_BUTTON } from "@/lib/ui";

interface HistoryViewProps {
  isAuditing: boolean;
  onOpen: (link: ScanLink) => void;
}

function yearsOf(scan: ScanSummary): string {
  const [start, end] = [scan.range_start.slice(0, 4), scan.range_end.slice(0, 4)];
  return start === end ? start : `${start}–${end}`;
}

export function HistoryView({ isAuditing, onOpen }: HistoryViewProps) {
  const [scans, setScans] = useState<ScanSummary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiJson<{ scans: ScanSummary[] }>("/api/scans")
      .then((body) => setScans(body.scans))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  return (
    <section className="max-w-[760px] space-y-4">
      <div className="space-y-1">
        <h1 className="text-[22px] font-medium tracking-[-0.02em]">Your scans</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          We save only these totals. The tweets themselves are in the browser you scanned with
        </p>
      </div>
      {error && <p role="alert" className="text-[13px] text-[var(--negative)]">{error}</p>}
      {!scans && !error && <p className="text-[13px] text-[var(--text-muted)]">Loading</p>}
      {scans?.length === 0 && (
        <p className={`${CARD} p-6 text-center text-[13px] text-[var(--text-secondary)]`}>
          No scans yet. Your first one will show up here
        </p>
      )}
      <ul className="space-y-2">
        {scans?.map((scan) => {
          const link = loadScanLink(scan.id);
          return (
            <li key={scan.id} className={`${CARD} px-4 py-3 flex flex-wrap items-center justify-between gap-3`}>
              <div className="min-w-0 space-y-0.5">
                <p className="text-[14px] font-medium">
                  {PERSONAS.find((p) => p.id === scan.persona)?.label ?? scan.persona_label}
                  {scan.about && <span className="font-normal text-[var(--text-muted)]"> as {scan.about}</span>}
                </p>
                <p className="text-xs text-[var(--text-muted)] tabular-nums">
                  {[
                    formatTweetDate(scan.created_at),
                    `${scan.audited.toLocaleString()} tweets checked`,
                    scan.range_start && yearsOf(scan),
                    scan.audited < scan.planned && "not finished",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p className="text-[13px] tabular-nums">
                  {scan.delete_first > 0 && (
                    <span className="text-red-700 dark:text-red-300 font-medium">
                      {scan.delete_first.toLocaleString()} to delete first,{" "}
                    </span>
                  )}
                  {scan.flagged.toLocaleString()} flagged in total
                </p>
              </div>
              {link ? (
                <button
                  type="button"
                  disabled={isAuditing}
                  onClick={() => onOpen(link)}
                  className={SECONDARY_BUTTON}
                >
                  See tweets
                </button>
              ) : (
                <span className="text-xs text-[var(--text-muted)]">Tweets are on another device</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
