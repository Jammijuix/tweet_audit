import type { FlaggedTweet, PersonaId } from "./types";

export interface StoredPersonaState {
  persona: PersonaId;
  auditedIds: string[];
  flaggedTweets: FlaggedTweet[];
  deletedIds: string[];
  keptIds: string[];
  updatedAt: string;
}

const STORAGE_PREFIX = "tweetaudit_state_v1_";

function storageKey(persona: PersonaId): string {
  return `${STORAGE_PREFIX}${persona}`;
}

export function createEmptyPersonaState(persona: PersonaId): StoredPersonaState {
  return {
    persona,
    auditedIds: [],
    flaggedTweets: [],
    deletedIds: [],
    keptIds: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadPersonaState(persona: PersonaId): StoredPersonaState {
  if (typeof window === "undefined") {
    return createEmptyPersonaState(persona);
  }
  try {
    const raw = window.localStorage.getItem(storageKey(persona));
    if (!raw) return createEmptyPersonaState(persona);
    const parsed = JSON.parse(raw) as Partial<StoredPersonaState>;
    return {
      persona,
      auditedIds: Array.isArray(parsed.auditedIds) ? parsed.auditedIds.map(String) : [],
      flaggedTweets: Array.isArray(parsed.flaggedTweets) ? parsed.flaggedTweets : [],
      deletedIds: Array.isArray(parsed.deletedIds) ? parsed.deletedIds.map(String) : [],
      keptIds: Array.isArray(parsed.keptIds) ? parsed.keptIds.map(String) : [],
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return createEmptyPersonaState(persona);
  }
}

export function savePersonaState(state: StoredPersonaState): void {
  if (typeof window === "undefined") return;
  try {
    const payload: StoredPersonaState = {
      ...state,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(storageKey(state.persona), JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors cleanly so auditing continues in memory.
  }
}

export function clearPersonaState(persona: PersonaId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(storageKey(persona));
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
