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

// Same key names as the older localStorage saves, which are still read as a fallback.
const STORAGE_PREFIX = "tweetaudit_state_v2_";
const DB_NAME = "tweetaudit";
const STORE_NAME = "persona_state";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((err: unknown) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

async function runInStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const request = action(tx.objectStore(STORE_NAME));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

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

export async function loadPersonaState(
  archiveKey: string,
  persona: PersonaId
): Promise<StoredPersonaState> {
  if (typeof window === "undefined" || !archiveKey) {
    return createEmptyPersonaState(archiveKey, persona);
  }
  const key = storageKey(archiveKey, persona);
  let parsed: Partial<StoredPersonaState> | undefined;
  try {
    parsed = await runInStore<StoredPersonaState | undefined>("readonly", (s) => s.get(key));
  } catch {
    // IndexedDB unavailable: fall through to any older save.
  }
  if (!parsed) {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) parsed = JSON.parse(raw) as Partial<StoredPersonaState>;
    } catch {
      // Ignore an unreadable older save.
    }
  }
  if (!parsed) return createEmptyPersonaState(archiveKey, persona);
  return {
    archiveKey,
    persona,
    auditedIds: Array.isArray(parsed.auditedIds) ? parsed.auditedIds.map(String) : [],
    flaggedTweets: Array.isArray(parsed.flaggedTweets) ? parsed.flaggedTweets : [],
    deletedIds: Array.isArray(parsed.deletedIds) ? parsed.deletedIds.map(String) : [],
    keptIds: Array.isArray(parsed.keptIds) ? parsed.keptIds.map(String) : [],
    updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
  };
}

/** Returns false when the browser could not store the progress. */
export async function savePersonaState(state: StoredPersonaState): Promise<boolean> {
  if (typeof window === "undefined" || !state.archiveKey) return true;
  const key = storageKey(state.archiveKey, state.persona);
  try {
    await runInStore("readwrite", (s) => s.put(state, key));
  } catch {
    return false;
  }
  window.localStorage.removeItem(key); // superseded by the IndexedDB copy
  return true;
}

export async function clearPersonaState(archiveKey: string, persona: PersonaId): Promise<void> {
  if (typeof window === "undefined" || !archiveKey) return;
  const key = storageKey(archiveKey, persona);
  window.localStorage.removeItem(key);
  try {
    await runInStore("readwrite", (s) => s.delete(key));
  } catch {
    // Nothing was stored.
  }
}
