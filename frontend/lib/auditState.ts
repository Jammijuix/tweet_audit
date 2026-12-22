import type { FlaggedTweet, PersonaId } from "./types";

export interface StoredPersonaState {
  archiveKey: string;
  persona: PersonaId;
  auditedIds: string[];
  flaggedTweets: FlaggedTweet[];
  deletedIds: string[];
  keptIds: string[];
  updatedAt: string;
}

const STORAGE_PREFIX = "tweetaudit_state_v2_";

function storageKey(archiveKey: string, persona: PersonaId): string {
  return `${STORAGE_PREFIX}${archiveKey}_${persona}`;
}

export function createEmptyPersonaState(
  archiveKey: string,
  persona: PersonaId
): StoredPersonaState {
  return {
    archiveKey,
    persona,
    auditedIds: [],
    flaggedTweets: [],
    deletedIds: [],
    keptIds: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadPersonaState(
  archiveKey: string,
  persona: PersonaId
): StoredPersonaState {
  if (typeof window === "undefined" || !archiveKey) {
    return createEmptyPersonaState(archiveKey, persona);
  }
  try {
    const raw = window.localStorage.getItem(storageKey(archiveKey, persona));
    if (!raw) return createEmptyPersonaState(archiveKey, persona);
    const parsed = JSON.parse(raw) as Partial<StoredPersonaState>;
    return {
      archiveKey,
      persona,
      auditedIds: Array.isArray(parsed.auditedIds) ? parsed.auditedIds.map(String) : [],
      flaggedTweets: Array.isArray(parsed.flaggedTweets) ? parsed.flaggedTweets : [],
      deletedIds: Array.isArray(parsed.deletedIds) ? parsed.deletedIds.map(String) : [],
      keptIds: Array.isArray(parsed.keptIds) ? parsed.keptIds.map(String) : [],
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return createEmptyPersonaState(archiveKey, persona);
  }
}

export function savePersonaState(state: StoredPersonaState): void {
  if (typeof window === "undefined" || !state.archiveKey) return;
  try {
    const payload: StoredPersonaState = {
      ...state,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(
      storageKey(state.archiveKey, state.persona),
      JSON.stringify(payload)
    );
  } catch {
    // Ignore storage quota errors cleanly so auditing continues in memory.
  }
}

export function clearPersonaState(archiveKey: string, persona: PersonaId): void {
  if (typeof window === "undefined" || !archiveKey) return;
  try {
    window.localStorage.removeItem(storageKey(archiveKey, persona));
  } catch {
    // Ignore storage errors cleanly.
  }
}

export function mergeAuditedIds(existing: string[], added: string[]): string[] {
  const seen = new Set(existing);
  for (const id of added) seen.add(id);
  return Array.from(seen);
}

export function mergeFlaggedTweets(
  existing: FlaggedTweet[],
  incoming: FlaggedTweet[]
): FlaggedTweet[] {
  const map = new Map<string, FlaggedTweet>();
  for (const t of existing) map.set(String(t.id), t);
  for (const t of incoming) map.set(String(t.id), t);
  return Array.from(map.values());
}
