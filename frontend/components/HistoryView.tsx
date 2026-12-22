"use client";

import { useEffect, useState } from "react";
import { apiJson, type ScanSummary } from "@/lib/api";
import { formatTweetDate } from "@/lib/archivePreview";
import { loadScanLink, type ScanLink } from "@/lib/scanLinks";
import { PERSONAS } from "@/lib/types";
import { CARD, SECONDARY_BUTTON } from "@/lib/ui";

interface HistoryViewProps {
  isAuditing: boolean;
  /** Resolves to false when this browser no longer has the tweets. */
  onOpen: (link: ScanLink) => Promise<boolean>;
}

function yearsOf(scan: ScanSummary): string {
  const [start, end] = [scan.range_start.slice(0, 4), scan.range_end.slice(0, 4)];
  return start === end ? start : `${start}–${end}`;
}

export function HistoryView({ isAuditing, onOpen }: HistoryViewProps) {
  const [scans, setScans] = useState<ScanSummary[] | null>(null);
  const [error, setError] = useState("");
  const [openingId, setOpeningId] = useState(0);
  const [missing, setMissing] = useState<{ id: number; reason: string } | null>(null);

  const open = async (scan: ScanSummary, link: ScanLink) => {
    setOpeningId(scan.id);
    setMissing(null);
    try {
      if (!(await onOpen(link))) {
        setMissing({
          id: scan.id,
          reason:
            scan.audited === 0
              ? "This scan stopped before any tweet was checked"
              : "These tweets are no longer saved in this browser. That happens after clearing site data or using a private window",
        });
      }
    } catch {
      setMissing({ id: scan.id, reason: "This browser could not read the saved tweets. Reload the page and try again" });
    } finally {
      setOpeningId(0);
    }
  };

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
      {isAuditing && (
        <p role="status" className={`${CARD} px-4 py-3 text-[13px]`}>
          A scan is running. You can open old results when it finishes or you pause it
        </p>
      )}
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
                  disabled={isAuditing || openingId !== 0}
                  onClick={() => void open(scan, link)}
                  className={SECONDARY_BUTTON}
                >
                  {openingId === scan.id ? "Opening" : "See tweets"}
                </button>
              ) : (
                <span className="text-xs text-[var(--text-muted)]">Tweets are on another device</span>
              )}
              {missing?.id === scan.id && (
                <p role="alert" className="w-full text-[13px] text-[var(--negative)]">
                  {missing.reason}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
