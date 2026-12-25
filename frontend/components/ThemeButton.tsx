"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "@/lib/theme";
import type { ThemeMode } from "@/lib/types";

const THEMES: Record<ThemeMode, { next: ThemeMode; label: string; icon: typeof Sun }> = {
  light: { next: "dark", label: "Light theme", icon: Sun },
  dark: { next: "system", label: "Dark theme", icon: Moon },
  system: { next: "light", label: "Same theme as your device", icon: Monitor },
};

/** Goes round light, dark and system. */
export function ThemeButton() {
  const [mode, setMode] = useTheme();
  const theme = THEMES[mode];
  return (
    <button
      type="button"
      onClick={() => setMode(theme.next)}
      title={theme.label}
      aria-label={`${theme.label}. Change theme`}
      className="h-11 w-11 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] inline-flex items-center justify-center cursor-pointer shrink-0 transition-colors duration-150"
    >
      <theme.icon className="h-[18px] w-[18px]" strokeWidth={2} />
    </button>
  );
}
