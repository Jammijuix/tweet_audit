import { useSyncExternalStore } from "react";
import { MEMBER_KEY } from "./beforePaint";

/** Remembers that someone logged in on this browser, so the home page does not flash before their work. */
const CHANGED = "tweetaudit-member";

export function rememberMember(): void {
  try {
    localStorage.setItem(MEMBER_KEY, "1");
  } catch {
    // Private browsing can refuse. They only see the home page for a moment.
  }
}

export function forgetMember(): void {
  try {
    localStorage.removeItem(MEMBER_KEY);
    window.dispatchEvent(new Event(CHANGED));
  } catch {
    // Nothing was saved then.
  }
}

function readMember(): boolean {
  try {
    return localStorage.getItem(MEMBER_KEY) !== null;
  } catch {
    return false;
  }
}

function subscribe(update: () => void): () => void {
  window.addEventListener(CHANGED, update);
  return () => window.removeEventListener(CHANGED, update);
}

/** Whether to offer the way back to someone's work instead of Log in and Sign up. */
export function useIsMember(): boolean {
  return useSyncExternalStore(subscribe, readMember, () => false);
}
