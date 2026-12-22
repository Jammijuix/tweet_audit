import { API_BASE_URL, type AuditStreamEvent, type ParsedTweet, type PersonaId } from "./types";

interface StreamAuditOptions {
  persona: PersonaId;
  username: string;
  tweets: ParsedTweet[];
  signal: AbortSignal;
  onBatch: (event: Extract<AuditStreamEvent, { type: "batch" }>) => void;
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body?.detail === "string") return body.detail;
  } catch {
    // Not a JSON error body
  }
  return `${response.status} ${response.statusText}`;
}

/** Sends tweets to the backend and reports each batch as it finishes. */
export async function streamAudit({
  persona,
  username,
  tweets,
  signal,
  onBatch,
}: StreamAuditOptions): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/api/audit/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      persona,
      username,
      tweets: tweets.map((t) => ({
        id: t.id,
        full_text: t.full_text,
        created_at: t.created_at,
        context: t.context,
      })),
    }),
  });
  if (!response.ok || !response.body) throw new Error(await readErrorDetail(response));

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  while (true) {
    const { done, value } = await reader.read();
    buffered += decoder.decode(value, { stream: !done });
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    for (const line of lines) {
      if (!line) continue;
      const event = JSON.parse(line) as AuditStreamEvent;
      if (event.type === "batch") onBatch(event);
      else if (event.type === "fatal") throw new Error(event.error);
      else return;
    }
    if (done) throw new Error("The backend stopped before the audit finished");
  }
}
