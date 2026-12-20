"use client";

import {
  RefreshCw,
  Trash2,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Monitor,
  Moon,
} from "lucide-react";
import type { BackendStatus, ThemeMode } from "@/lib/types";

interface HeaderBarProps {
  backendStatus: BackendStatus;
  hasSessionData: boolean;
  isSidebarOpen: boolean;
  themeMode: ThemeMode;
  onToggleSidebar: () => void;
  onChangeTheme: (mode: ThemeMode) => void;
  onRetryHealth: () => void;
  onClearSession: () => void;
}

const THEME_OPTIONS: Array<{ mode: ThemeMode; label: string; icon: typeof Sun }> = [
  { mode: "light", label: "Light theme", icon: Sun },
  { mode: "system", label: "System theme", icon: Monitor },
  { mode: "dark", label: "Dark theme", icon: Moon },
];

export function HeaderBar({
  backendStatus,
  hasSessionData,
  isSidebarOpen,
  themeMode,
  onToggleSidebar,
  onChangeTheme,
  onRetryHealth,
  onClearSession,
}: HeaderBarProps) {
  return (
    <header className="h-14 border-b border-[var(--hairline)] bg-[var(--surface-deep)]/90 backdrop-blur-sm sticky top-0 z-20">
      <div className="max-w-[1440px] mx-auto px-6 h-full flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onToggleSidebar}
            title={isSidebarOpen ? "Close side panel" : "Open side panel"}
            aria-label={isSidebarOpen ? "Close side panel" : "Open side panel"}
            aria-expanded={isSidebarOpen}
            className="h-8 w-8 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0"
          >
            {isSidebarOpen ? (
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
            ) : (
              <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} />
            )}
          </button>

          <div className="h-6 w-6 rounded-[6px] bg-[var(--accent-fill)] text-[var(--accent-ink)] flex items-center justify-center shrink-0">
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
          <span className="text-[15px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
            TweetAudit
          </span>
          <span className="hidden md:inline text-xs text-[var(--text-muted)] pl-3 border-l border-[var(--hairline)]">
            Local browser session
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {hasSessionData && (
            <button
              type="button"
              onClick={onClearSession}
              className="h-8 px-3 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">Clear archive</span>
            </button>
          )}

          {/* Theme toggle: Light / System / Dark */}
          <div
            role="group"
            aria-label="Theme"
            className="h-8 p-0.5 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] inline-flex items-center gap-0.5"
          >
            {THEME_OPTIONS.map(({ mode, label, icon: Icon }) => {
              const active = themeMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeTheme(mode)}
                  title={label}
                  aria-label={label}
                  aria-pressed={active}
                  className={`h-6.5 w-6.5 rounded-[6px] inline-flex items-center justify-center transition-colors duration-150 cursor-pointer ${
                    active
                      ? "bg-[var(--surface-raised)] text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              );
            })}
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums pl-1">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                backendStatus === "online"
                  ? "bg-[var(--positive)]"
                  : backendStatus === "offline"
                    ? "bg-[var(--negative)]"
                    : "bg-[var(--text-muted)]"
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
            className="h-8 w-8 rounded-[8px] border border-[var(--hairline)] bg-[var(--surface-card)] hover:bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center justify-center transition-colors duration-150 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </header>
  );
}
