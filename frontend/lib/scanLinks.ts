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

/** Forgets scans, and returns the results that no other scan in this browser still needs. */
export function removeScanLinks(scanIds: number[]): ScanLink[] {
  const removed = new Map<string, ScanLink>();
  for (const id of scanIds) {
    const link = loadScanLink(id);
    if (link) removed.set(`${link.archiveKey}|${link.persona}`, link);
    window.localStorage.removeItem(`${PREFIX}${id}`);
  }
  for (const key of Object.keys(window.localStorage)) {
    if (!key.startsWith(PREFIX)) continue;
    const link = loadScanLink(Number(key.slice(PREFIX.length)));
    if (link) removed.delete(`${link.archiveKey}|${link.persona}`);
  }
  return Array.from(removed.values());
}
