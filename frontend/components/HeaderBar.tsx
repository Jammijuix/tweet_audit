"use client";

import { RefreshCw, ShieldCheck, Lock, Trash2 } from "lucide-react";
import type { BackendStatus } from "@/lib/types";

interface HeaderBarProps {
  backendStatus: BackendStatus;
  hasSessionData: boolean;
  onRetryHealth: () => void;
  onClearSession: () => void;
}

export function HeaderBar({
  backendStatus,
  hasSessionData,
  onRetryHealth,
  onClearSession,
}: HeaderBarProps) {
  return (
    <header className="border-b border-slate-800/80 bg-slate-950/75 backdrop-blur-md sticky top-0 z-20">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold tracking-tight text-white text-base">
                TweetAudit
              </span>
              <span
                title="Tweets remain only in browser tab memory and vanish when you close the tab. Zero database."
                className="hidden sm:inline-flex items-center gap-1 rounded-full bg-slate-900 border border-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-300"
              >
                <Lock className="h-3 w-3 text-emerald-400" />
                Ephemeral Session • No DB
              </span>
            </div>
            <p className="text-xs text-slate-400 hidden sm:block">
              Private in-browser .zip extraction &amp; 5-year batched AI audit
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {hasSessionData && (
            <button
              type="button"
              onClick={onClearSession}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:border-rose-500/40 hover:text-rose-300 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Clear Session</span>
            </button>
          )}

          <div
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium border ${
              backendStatus === "online"
                ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
                : backendStatus === "offline"
                  ? "bg-rose-500/10 border-rose-500/25 text-rose-300"
                  : "bg-slate-900 border-slate-800 text-slate-400"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                backendStatus === "online"
                  ? "bg-emerald-400"
                  : backendStatus === "offline"
                    ? "bg-rose-400"
                    : "bg-slate-500 animate-pulse"
              }`}
            />
            {backendStatus === "online"
              ? "FastAPI Connected"
              : backendStatus === "offline"
                ? "Backend Offline"
                : "Checking API..."}
          </div>

          <button
            type="button"
            onClick={onRetryHealth}
            title="Recheck backend connection"
            className="p-2 rounded-lg border border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200 hover:border-slate-700 transition cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${backendStatus === "checking" ? "animate-spin" : ""}`}
            />
          </button>
        </div>
      </div>
    </header>
  );
}
