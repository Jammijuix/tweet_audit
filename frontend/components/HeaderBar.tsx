"use client";

import { ChartColumn, History, PanelLeftClose, PanelLeftOpen, ScanSearch, UserRound } from "lucide-react";
import { Logo } from "./Logo";
import { ThemeButton } from "./ThemeButton";

export type View = "audit" | "history" | "profile" | "admin";

interface HeaderBarProps {
  view: View;
  isAdmin: boolean;
  needsCredit: boolean; // puts a dot on Admin
  isPanelOpen: boolean;
  onTogglePanel: () => void;
  onChangeView: (view: View) => void;
}

const VIEWS: Array<{ id: View; label: string; icon: typeof History }> = [
  { id: "audit", label: "Audit", icon: ScanSearch },
  { id: "history", label: "History", icon: History },
  { id: "admin", label: "Admin", icon: ChartColumn },
  { id: "profile", label: "Profile", icon: UserRound },
];

export function HeaderBar({
  view,
  isAdmin,
  needsCredit,
  isPanelOpen,
  onTogglePanel,
  onChangeView,
}: HeaderBarProps) {
  const PanelIcon = isPanelOpen ? PanelLeftClose : PanelLeftOpen;
  const panelLabel = isPanelOpen ? "Hide side panel" : "Show side panel";
  return (
    <header className="sticky top-0 z-20 px-3 sm:px-6 pt-3">
      <div className="max-w-[1152px] mx-auto h-[60px] rounded-full bg-[var(--surface-card)] shadow-[0_8px_28px_rgb(10_20_70/0.14)] px-2 sm:px-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePanel}
            title={panelLabel}
            aria-label={panelLabel}
            aria-expanded={isPanelOpen}
            className={`h-11 w-11 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] inline-flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 ${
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
              className={`h-11 px-3 sm:px-4 rounded-full text-[15px] inline-flex items-center gap-1.5 transition-colors duration-150 cursor-pointer ${
                view === id
                  ? "bg-[#14204a] text-white dark:bg-[#ffb400] dark:text-[#14204a] font-bold"
                  : "text-[var(--text-secondary)] font-semibold hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon className="hidden sm:block h-4 w-4" strokeWidth={1.5} />
              {label}
              {id === "admin" && needsCredit && (
                <span role="img" aria-label="AI credit is low" className="h-1.5 w-1.5 rounded-full bg-[var(--negative)]" />
              )}
            </button>
          ))}
        </nav>
        <ThemeButton />
      </div>
    </header>
  );
}
