import type { PersonaId } from "./types";

/** Remembers which results in this browser belong to a scan. The server only knows the totals. */
export interface ScanLink {
  archiveKey: string;
  persona: PersonaId;
}

const PREFIX = "tweetaudit_scan_";

export function saveScanLink(scanId: number, link: ScanLink): void {
  try {
    window.localStorage.setItem(`${PREFIX}${scanId}`, JSON.stringify(link));
  } catch {
    // Storage is full or blocked: the scan still works, but history cannot reopen it.
  }
}

export function loadScanLink(scanId: number): ScanLink | null {
  try {
    return JSON.parse(window.localStorage.getItem(`${PREFIX}${scanId}`) ?? "null") as ScanLink | null;
  } catch {
    return null;
  }
}
