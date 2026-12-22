import { formatTweetDate } from "./archivePreview";
import { categoryOf, categoryStyle, priorityOf } from "./categories";
import type { FlaggedTweet } from "./types";

export interface ReportSection {
  title: string;
  color: string;
  tweets: FlaggedTweet[];
}

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value: string): string {
  // Spreadsheets run cells that start with these characters as formulas.
  const safe = /^[=+\-\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** Only the tweets still to delete, one per row with its link. */
export function downloadCsv(name: string, tweets: FlaggedTweet[]) {
  const rows = tweets.map((t) => [
    t.tweet_url,
    priorityOf(t),
    categoryStyle(categoryOf(t)).label,
    t.reason,
    t.text,
    formatTweetDate(t.created_at),
  ]);
  const lines = [["Link", "Priority", "Type", "Reason", "Tweet", "Date"], ...rows].map((row) =>
    row.map(csvCell).join(",")
  );
  // The first character tells Excel the file is UTF-8, so emoji display properly.
  download(`tweets_to_delete_${name}.csv`, `\uFEFF${lines.join("\r\n")}`, "text/csv");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Everything, as a page that opens in any browser with a link on each tweet. */
export function downloadReport(name: string, checkedFor: string, sections: ReportSection[]) {
  const card = (t: FlaggedTweet) => `<li>
<p class="meta">${escapeHtml(categoryStyle(categoryOf(t)).label)} · ${escapeHtml(formatTweetDate(t.created_at))}</p>
<p class="tweet">${escapeHtml(t.text)}</p>
<p class="reason">${escapeHtml(t.reason)}</p>
<a href="${escapeHtml(t.tweet_url)}" target="_blank" rel="noreferrer">Open on X to delete</a>
</li>`;
  const body = sections
    .filter((s) => s.tweets.length > 0)
    .map(
      (s) =>
        `<h2 style="border-color:${s.color}">${s.title} (${s.tweets.length.toLocaleString()})</h2>\n<ul>${s.tweets.map(card).join("\n")}</ul>`
    )
    .join("\n");
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>TweetAudit full report</title>
<style>
:root{color-scheme:light dark}
body{font:15px/1.5 system-ui,sans-serif;max-width:720px;margin:0 auto;padding:24px 16px}
h1{font-size:24px;margin:0}h2{font-size:18px;margin:32px 0 12px;padding-left:10px;border-left:4px solid}
ul{list-style:none;margin:0;padding:0}li{border:1px solid #8884;border-radius:10px;padding:14px;margin-bottom:10px;break-inside:avoid}
p{margin:0 0 6px;overflow-wrap:anywhere}.tweet{white-space:pre-wrap}.meta,.reason,.intro{font-size:13px;opacity:.75}
a{display:inline-block;padding:6px 0;font-weight:600;color:inherit}
</style></head><body>
<h1>TweetAudit full report</h1>
<p class="intro">Checked for: ${escapeHtml(checkedFor)} · ${escapeHtml(formatTweetDate(new Date().toISOString()))}</p>
${body}
</body></html>`;
  download(`tweet_report_${name}.html`, html, "text/html");
}
