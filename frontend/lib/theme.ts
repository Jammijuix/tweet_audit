import { useEffect, useSyncExternalStore } from "react";
import { THEME_KEY } from "./beforePaint";
import type { ThemeMode } from "./types";

const CHANGED = "tweetaudit-theme"; // tells every part of the page

const darkScreen = () => window.matchMedia("(prefers-color-scheme: dark)");

function readTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
}

function subscribe(update: () => void): () => void {
  window.addEventListener(CHANGED, update);
  window.addEventListener("storage", update); // changed in another tab
  return () => {
    window.removeEventListener(CHANGED, update);
    window.removeEventListener("storage", update);
  };
}

function setTheme(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    return; // Private browsing can refuse. The device's own theme stays.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** The chosen theme and a way to change it. "system" follows the device, also when it changes later. */
export function useTheme(): [ThemeMode, (mode: ThemeMode) => void] {
  const mode = useSyncExternalStore(subscribe, readTheme, () => "system" as const);
  useEffect(() => {
    const apply = () =>
      document.documentElement.classList.toggle("dark", mode === "dark" || (mode === "system" && darkScreen().matches));
    apply();
    const screen = darkScreen();
    screen.addEventListener("change", apply);
    return () => screen.removeEventListener("change", apply);
  }, [mode]);
  return [mode, setTheme];
}
