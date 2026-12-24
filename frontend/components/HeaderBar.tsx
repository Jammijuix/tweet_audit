"use client";

import { ChartColumn, History, Monitor, Moon, PanelLeftClose, PanelLeftOpen, ScanSearch, Sun, UserRound } from "lucide-react";
import type { ThemeMode } from "@/lib/types";
import { Logo } from "./Logo";

export type View = "audit" | "history" | "profile" | "admin";

interface HeaderBarProps {
  view: View;
  isAdmin: boolean;
  needsCredit: boolean; // puts a dot on Admin
  themeMode: ThemeMode;
  isPanelOpen: boolean;
  onTogglePanel: () => void;
  onChangeView: (view: View) => void;
  onChangeTheme: (mode: ThemeMode) => void;
}

const VIEWS: Array<{ id: View; label: string; icon: typeof Sun }> = [
  { id: "audit", label: "Audit", icon: ScanSearch },
  { id: "history", label: "History", icon: History },
  { id: "admin", label: "Admin", icon: ChartColumn },
  { id: "profile", label: "Profile", icon: UserRound },
];

const THEMES: Record<ThemeMode, { next: ThemeMode; label: string; icon: typeof Sun }> = {
  light: { next: "dark", label: "Light theme", icon: Sun },
  dark: { next: "system", label: "Dark theme", icon: Moon },
  system: { next: "light", label: "System theme", icon: Monitor },
};

export function HeaderBar({
  view,
  isAdmin,
  needsCredit,
  themeMode,
  isPanelOpen,
  onTogglePanel,
  onChangeView,
  onChangeTheme,
}: HeaderBarProps) {
  const PanelIcon = isPanelOpen ? PanelLeftClose : PanelLeftOpen;
  const panelLabel = isPanelOpen ? "Hide side panel" : "Show side panel";
  const theme = THEMES[themeMode];
  return (
    <header className="h-14 border-b border-[var(--hairline)] bg-[var(--surface-deep)]/90 backdrop-blur-sm sticky top-0 z-20">
      <div className="max-w-[1200px] mx-auto px-3 sm:px-5 h-full flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePanel}
            title={panelLabel}
            aria-label={panelLabel}
            aria-expanded={isPanelOpen}
            className={`h-10 w-10 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] inline-flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 ${
              view === "audit" ? "" : "invisible"
            }`}
          >
            <PanelIcon className="h-4 w-4" strokeWidth={1.5} />
          </button>
          {/* Phones need the room for the buttons */}
          <span className="hidden sm:block">
            <Logo />
          </span>
        </div>
        <nav aria-label="Main" className="flex items-center gap-0.5 sm:gap-1">
          {VIEWS.filter((item) => item.id !== "admin" || isAdmin).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onChangeView(id)}
              aria-current={view === id ? "page" : undefined}
              className={`h-10 px-2.5 sm:px-3 rounded-[8px] text-[13px] inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
                view === id
                  ? "bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon className="hidden min-[430px]:block h-4 w-4" strokeWidth={1.5} />
              {label}
              {id === "admin" && needsCredit && (
                <span role="img" aria-label="AI credit is low" className="h-1.5 w-1.5 rounded-full bg-[var(--negative)]" />
              )}
            </button>
          ))}
        </nav>
        <button
          type="button"
          onClick={() => onChangeTheme(theme.next)}
          title={theme.label}
          aria-label={`${theme.label}. Change theme`}
          className="h-10 w-10 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center cursor-pointer shrink-0"
        >
          <theme.icon className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </div>
    </header>
  );
}
