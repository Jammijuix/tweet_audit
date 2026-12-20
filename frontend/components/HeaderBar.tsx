"use client";

import { RefreshCw, Trash2 } from "lucide-react";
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
    <header className="h-14 border-b border-[rgba(237,237,237,0.08)] bg-[#0f0f10]/90 backdrop-blur-sm sticky top-0 z-20">
      <div className="max-w-[1440px] mx-auto px-6 h-full flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-6 w-6 rounded-[6px] bg-[#ededed] text-[#141415] flex items-center justify-center shrink-0">
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3 4.5H13M3 8H9.5M3 11.5H7"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <span className="text-[15px] font-medium tracking-[-0.01em] text-[#ededed]">
            TweetAudit
          </span>
          <span className="hidden sm:inline text-xs text-[#85858b] pl-3 border-l border-[rgba(237,237,237,0.08)]">
            Local browser session
          </span>
        </div>

        <div className="flex items-center gap-3">
          {hasSessionData && (
            <button
              type="button"
              onClick={onClearSession}
              className="h-8 px-3 rounded-[8px] border border-[rgba(237,237,237,0.08)] bg-[#19191b] hover:bg-[#232325] text-xs font-normal text-[#a1a1a6] hover:text-[#ededed] inline-flex items-center gap-2 transition-colors duration-150 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              Clear archive
            </button>
          )}

          <div className="flex items-center gap-2 text-xs text-[#a1a1a6] tabular-nums">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                backendStatus === "online"
                  ? "bg-[#4cc38a]"
                  : backendStatus === "offline"
                    ? "bg-[#e5484d]"
                    : "bg-[#85858b]"
              }`}
            />
            <span>
              {backendStatus === "online"
                ? "API connected"
                : backendStatus === "offline"
                  ? "API offline"
                  : "Checking API"}
            </span>
          </div>

          <button
            type="button"
            onClick={onRetryHealth}
            title="Recheck API status"
            aria-label="Recheck API status"
            className="h-8 w-8 rounded-[8px] border border-[rgba(237,237,237,0.08)] bg-[#19191b] hover:bg-[#232325] text-[#85858b] hover:text-[#ededed] inline-flex items-center justify-center transition-colors duration-150 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </header>
  );
}
