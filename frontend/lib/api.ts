import type { PersonaId } from "./types";

export interface Me {
  email: string;
  about: string;
  is_admin: boolean;
  /** Null means no limit. */
  tweets_left: number | null;
  voice_available: boolean;
}

export interface ScanSummary {
  id: number;
  persona: PersonaId;
  persona_label: string;
  about: string;
  range_start: string;
  range_end: string;
  planned: number;
  audited: number;
  flagged: number;
  delete_first: number;
  created_at: string;
}

export interface UsageTotals {
  scans: number;
  tweets: number;
  flagged: number;
  failed: number;
  api_calls: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
}

export interface AdminOverview {
  totals: UsageTotals & { users: number; active_users: number };
  days: Array<UsageTotals & { day: string }>;
  users: Array<
    UsageTotals & {
      email: string;
      about: string;
      is_admin: boolean;
      created_at: string;
      last_seen_at: string;
    }
  >;
  recent: Array<
    ScanSummary & { email: string; model: string; api_calls: number; tokens: number; cost_usd: number }
  >;
}

/** The server answered, but refused the request. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

/** Hosted, the site and API share one address. Locally the API is on port 8000 of the same host,
 *  because browsers do not send the login cookie between "localhost" and "127.0.0.1". */
function apiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/$/, "");
  return process.env.NODE_ENV === "development" ? `http://${window.location.hostname}:8000` : "";
}

async function errorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body?.detail === "string") return body.detail;
  } catch {
    // Not a JSON error body
  }
  return "Something went wrong on the server. Try again in a moment.";
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${apiBase()}${path}`, { ...init, credentials: "include", cache: "no-store" });
  } catch (err: unknown) {
    if (init.signal?.aborted) throw err;
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  if (!response.ok) throw new ApiError(await errorDetail(response), response.status);
  return response;
}

/** Shared links and phone networks sometimes lose a request, which would leave a button spinning.
 *  So give up on a silent one and ask again, only where asking twice is harmless. */
const RETRY_AFTER_MS = 12_000;
const GIVE_UP_AFTER_MS = 90_000; // free hosting can take about a minute to wake

async function fetchWithRetry(path: string, init: RequestInit): Promise<Response> {
  const canRepeat = init.method === "GET" || path === "/api/auth/login";
  if (!canRepeat) return apiFetch(path, init);
  for (const wait of [RETRY_AFTER_MS, GIVE_UP_AFTER_MS]) {
    const signal = AbortSignal.timeout(wait);
    try {
      return await apiFetch(path, { ...init, signal });
    } catch (err: unknown) {
      if (!signal.aborted) throw err;
    }
  }
  throw new Error("The server is not answering. Check your connection and try again.");
}

export async function apiJson<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetchWithRetry(path, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  return (await response.json()) as T;
}
