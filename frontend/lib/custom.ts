import { PERSONAS, type CustomRules, type PersonaId, type ResultsId } from "./types";

/** What someone asked for in their own words, and the points the AI took from it. */
export interface CustomWish {
  text: string;
  rules: CustomRules;
}

const PREFIX = "tweetaudit_custom_";
const CURRENT_KEY = "tweetaudit_custom_current";

/** Each set of points gets its own results, so changing them never mixes old and new verdicts. */
export function resultsIdFor(persona: PersonaId, wish: CustomWish | null): ResultsId {
  if (persona !== "custom" || !wish) return persona;
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const char of JSON.stringify([wish.rules.flag, wish.rules.keep])) {
    const code = char.codePointAt(0) ?? 0;
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return `custom_${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

export function personaOf(id: ResultsId): PersonaId {
  return id.startsWith("custom") ? "custom" : (id as PersonaId);
}

export function labelOf(id: ResultsId): string {
  return PERSONAS.find((p) => p.id === personaOf(id))?.label ?? id;
}

function read(key: string): CustomWish | null {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null") as CustomWish | null;
  } catch {
    return null;
  }
}

export function loadWish(id: ResultsId): CustomWish | null {
  return read(`${PREFIX}${id}`);
}

export function loadCurrentWish(): CustomWish | null {
  return read(CURRENT_KEY);
}

/** Remembers the wish for next time, and under its results so History can bring it back. */
export function saveCurrentWish(wish: CustomWish): void {
  try {
    window.localStorage.setItem(CURRENT_KEY, JSON.stringify(wish));
    window.localStorage.setItem(`${PREFIX}${resultsIdFor("custom", wish)}`, JSON.stringify(wish));
  } catch {
    // Storage is full or blocked: the wish still works until the page closes.
  }
}

export function forgetWish(id: ResultsId): void {
  window.localStorage.removeItem(`${PREFIX}${id}`);
}
