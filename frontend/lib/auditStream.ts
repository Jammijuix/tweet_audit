import { apiFetch } from "./api";
import type { AuditStreamEvent, CustomRules, ParsedTweet, PersonaId } from "./types";

interface StreamAuditOptions {
  scanId: number;
  persona: PersonaId;
  custom?: CustomRules;
  username: string;
  tweets: ParsedTweet[];
  signal: AbortSignal;
  onBatch: (event: Extract<AuditStreamEvent, { type: "batch" }>) => void;
}

/** Sends tweets to the backend and reports each batch as it finishes. */
export async function streamAudit({
  scanId,
  persona,
  custom,
  username,
  tweets,
  signal,
  onBatch,
}: StreamAuditOptions): Promise<void> {
  const response = await apiFetch("/api/audit/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      scan_id: scanId,
      persona,
      custom,
      username,
      tweets: tweets.map((t) => ({
        id: t.id,
        full_text: t.full_text,
        created_at: t.created_at,
        context: t.context,
      })),
    }),
  });
  if (!response.body) throw new Error("This browser cannot read live results");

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
