import type { FlaggedTweet, ParsedTweet, ResultsId } from "./types";

export interface StoredPersonaState {
  archiveKey: string;
  persona: ResultsId;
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
    request.onsuccess = () => {
      const db = request.result;
      // Browsers can drop an idle connection, so open a new one next time.
      db.onclose = () => (dbPromise = null);
      resolve(db);
    };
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
  try {
    return await runOnce(mode, action);
  } catch {
    dbPromise = null; // the connection may be stale, so try once more with a new one
    return runOnce(mode, action);
  }
}

async function runOnce<T>(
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

function storageKey(archiveKey: string, persona: ResultsId): string {
  return `${STORAGE_PREFIX}${archiveKey}_${persona}`;
}

export function createEmptyPersonaState(
  archiveKey: string,
  persona: ResultsId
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
  persona: ResultsId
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

/** Joins two saves of the same archive. The newer verdict wins for tweets checked twice. */
function mergeStates(older: StoredPersonaState, newer: StoredPersonaState): StoredPersonaState {
  const checkedAgain = new Set(newer.auditedIds);
  const union = (a: string[], b: string[]) => Array.from(new Set([...a, ...b]));
  return {
    ...newer,
    auditedIds: union(older.auditedIds, newer.auditedIds),
    flaggedTweets: [
      ...older.flaggedTweets.filter((t) => !checkedAgain.has(t.id)),
      ...newer.flaggedTweets,
    ],
    deletedIds: union(older.deletedIds, newer.deletedIds),
    keptIds: union(older.keptIds, newer.keptIds),
  };
}

function backupKey(archiveKey: string, persona: ResultsId): string {
  return `${storageKey(archiveKey, persona)}_backup`;
}

async function loadBackup(archiveKey: string, persona: ResultsId): Promise<StoredPersonaState> {
  const saved = await runInStore<StoredPersonaState | undefined>("readonly", (s) =>
    s.get(backupKey(archiveKey, persona))
  );
  return saved ?? createEmptyPersonaState(archiveKey, persona);
}

/** Starts the archive afresh, but keeps the old results so History can still open them. */
export async function clearPersonaState(archiveKey: string, persona: ResultsId): Promise<void> {
  if (typeof window === "undefined" || !archiveKey) return;
  const key = storageKey(archiveKey, persona);
  const backup = mergeStates(
    await loadBackup(archiveKey, persona),
    await loadPersonaState(archiveKey, persona)
  );
  await runInStore("readwrite", (s) => s.put(backup, backupKey(archiveKey, persona)));
  await runInStore("readwrite", (s) => s.delete(key));
  window.localStorage.removeItem(key);
}

/** Brings back everything ever saved for an archive. Returns false when this browser has nothing. */
export async function restoreSavedResults(archiveKey: string, persona: ResultsId): Promise<boolean> {
  const merged = mergeStates(
    await loadBackup(archiveKey, persona),
    await loadPersonaState(archiveKey, persona)
  );
  if (merged.auditedIds.length === 0 && merged.flaggedTweets.length === 0) return false;
  if (!(await savePersonaState(merged))) throw new Error("This browser is out of storage space");
  return true;
}

/** Permanently removes everything saved for an archive and persona. */
export async function deleteSavedResults(archiveKey: string, persona: ResultsId): Promise<void> {
  const key = storageKey(archiveKey, persona);
  await runInStore("readwrite", (s) => s.delete(key));
  await runInStore("readwrite", (s) => s.delete(backupKey(archiveKey, persona)));
  window.localStorage.removeItem(key);
}

export type SavedKeys = Partial<Record<ResultsId, string>>;

/**
 * Finds earlier results for these tweets, even when the file was renamed or downloaded again.
 * Gives the archive key with the most tweets in common for each persona.
 */
export async function findSavedKeys(tweets: ParsedTweet[], ownKey: string): Promise<SavedKeys> {
  const ids = new Set(tweets.map((t) => t.id));
  const best: Partial<Record<ResultsId, { key: string; shared: number }>> = {};
  const keys = await runInStore("readonly", (s) => s.getAllKeys());
  for (const key of keys) {
    if (String(key).endsWith("_backup")) continue; // cleared by the user
    const saved = await runInStore<StoredPersonaState | undefined>("readonly", (s) => s.get(key));
    if (!saved) continue;
    const shared = saved.auditedIds.reduce((count, id) => count + (ids.has(id) ? 1 : 0), 0);
    const current = best[saved.persona]?.shared ?? 0;
    if (shared > current || (shared > 0 && shared === current && saved.archiveKey === ownKey)) {
      best[saved.persona] = { key: saved.archiveKey, shared };
    }
  }
  return Object.fromEntries(Object.entries(best).map(([persona, match]) => [persona, match?.key]));
}
