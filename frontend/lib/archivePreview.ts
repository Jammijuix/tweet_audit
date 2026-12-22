import { BlobReader, TextWriter, ZipReader, type Entry, type FileEntry } from "@zip.js/zip.js";
import { MAX_WINDOW_YEARS, type LoadedSessionArchive, type ParsedTweet } from "./types";

interface RawArchiveTweet {
  id?: string | number;
  id_str?: string;
  full_text?: string;
  text?: string;
  created_at?: string;
  in_reply_to_status_id_str?: string | null;
  in_reply_to_screen_name?: string | null;
}

interface RawArchiveEntry {
  tweet?: RawArchiveTweet;
}

const TWEETS_JS_ENTRY_RE = /(?:^|\/)(?:data\/)?tweets?(?:-part\d+)?\.js(?:on)?$/i;

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatTweetDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(parsed);
}

export function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addYearsIso(isoDate: string, years: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

export function clampEndDateToMaxWindow(
  startIso: string,
  desiredEndIso: string,
  maxArchiveIso?: string | null
): string {
  if (!startIso) return desiredEndIso;
  const maxAllowed = addYearsIso(startIso, MAX_WINDOW_YEARS);
  let clamped = desiredEndIso && desiredEndIso >= startIso ? desiredEndIso : startIso;
  if (clamped > maxAllowed) clamped = maxAllowed;
  if (maxArchiveIso && clamped > maxArchiveIso) clamped = maxArchiveIso;
  return clamped;
}

function unescapeHtmlEntities(input: string): string {
  return input
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#x27;", "'");
}

function parseTweetScriptText(rawContent: string, fileName: string): Array<RawArchiveEntry & RawArchiveTweet> {
  const trimmed = rawContent.trim();
  const arrayStart = trimmed.indexOf("[");
  if (arrayStart === -1) {
    throw new Error(`No JSON array found in ${fileName}.`);
  }

  let jsonSlice = trimmed.slice(arrayStart);
  if (jsonSlice.endsWith(";")) {
    jsonSlice = jsonSlice.slice(0, -1).trimEnd();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonSlice);
  } catch {
    throw new Error(`Could not parse tweet JSON inside ${fileName}.`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`${fileName} does not contain a tweet array.`);
  }
  return parsed as Array<RawArchiveEntry & RawArchiveTweet>;
}

// Replying to someone this often suggests they know each other.
const FRIEND_REPLY_COUNT = 5;

function normalizeAndCollectTweets(
  chunks: Array<{ name: string; content: string }>,
  sourceName: string,
  sourceSizeBytes: number
): LoadedSessionArchive {
  const seenIds = new Set<string>();
  const originalTweets: ParsedTweet[] = [];
  const replyTargets: Array<{ tweet: ParsedTweet; handle: string }> = [];
  const repliesByHandle = new Map<string, number>();
  let totalEntries = 0;
  let retweetCount = 0;
  let replyCount = 0;
  let minTime = Number.POSITIVE_INFINITY;
  let maxTime = Number.NEGATIVE_INFINITY;

  for (const chunk of chunks) {
    const entries = parseTweetScriptText(chunk.content, chunk.name);
    totalEntries += entries.length;

    for (const entry of entries) {
      const raw = entry?.tweet ?? entry;
      if (!raw || typeof raw !== "object") continue;

      const rawId = raw.id_str ?? raw.id;
      if (rawId === undefined || rawId === null) continue;
      const id = String(rawId);

      const rawText = typeof raw.full_text === "string" ? raw.full_text : typeof raw.text === "string" ? raw.text : "";
      const text = unescapeHtmlEntities(rawText);

      if (text.startsWith("RT @")) {
        retweetCount += 1;
        continue;
      }

      if (seenIds.has(id)) continue;
      seenIds.add(id);

      const ts = typeof raw.created_at === "string" ? Date.parse(raw.created_at) : Number.NaN;
      const timestampMs = Number.isNaN(ts) ? 0 : ts;
      if (timestampMs > 0) {
        if (timestampMs < minTime) minTime = timestampMs;
        if (timestampMs > maxTime) maxTime = timestampMs;
      }

      const isReply = Boolean(raw.in_reply_to_status_id_str);
      if (isReply) replyCount += 1;

      const tweet: ParsedTweet = {
        id,
        full_text: text,
        created_at: timestampMs > 0 ? new Date(timestampMs).toISOString() : String(raw.created_at ?? ""),
        timestampMs,
        isReply,
        context: isReply ? "reply" : "",
      };
      originalTweets.push(tweet);

      const handle = raw.in_reply_to_screen_name?.toLowerCase();
      if (isReply && handle) {
        replyTargets.push({ tweet, handle });
        repliesByHandle.set(handle, (repliesByHandle.get(handle) ?? 0) + 1);
      }
    }
  }

  for (const { tweet, handle } of replyTargets) {
    if ((repliesByHandle.get(handle) ?? 0) >= FRIEND_REPLY_COUNT) tweet.context = "friend";
  }

  // Sort oldest-first so "First 5 years" audits chronologically from earliest post onward
  originalTweets.sort((a, b) => a.timestampMs - b.timestampMs);

  const earliestDateIso = Number.isFinite(minTime) ? toIsoDate(minTime) : null;
  const latestDateIso = Number.isFinite(maxTime) ? toIsoDate(maxTime) : null;
  const firstId = originalTweets[0]?.id ?? "none";
  const lastId = originalTweets[originalTweets.length - 1]?.id ?? "none";
  const archiveKey = `${sourceName}:${originalTweets.length}:${firstId}:${lastId}`
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 120);

  return {
    summary: {
      archiveKey,
      sourceName,
      sourceSizeBytes,
      extractedFiles: chunks.map((c) => c.name),
      totalEntries,
      originalCount: originalTweets.length,
      retweetCount,
      replyCount,
      earliestDateIso,
      latestDateIso,
    },
    originalTweets,
  };
}

function tweetPartRank(filename: string): number {
  const match = filename.match(/-part(\d+)\./i);
  return match ? Number(match[1]) : 0;
}

function compareTweetFilenames(a: string, b: string): number {
  const rankDiff = tweetPartRank(a) - tweetPartRank(b);
  if (rankDiff !== 0) return rankDiff;
  return a.localeCompare(b, undefined, { numeric: true });
}

export async function loadArchiveFromFiles(
  files: File[],
  onProgress?: (message: string) => void
): Promise<LoadedSessionArchive> {
  if (files.length === 0) {
    throw new Error("No files selected.");
  }

  const zipFiles = files
    .filter((f) => f.name.toLowerCase().endsWith(".zip"))
    .sort((a, b) => compareTweetFilenames(a.name, b.name));

  if (zipFiles.length > 0) {
    const chunks: Array<{ name: string; content: string }> = [];
    let totalSize = 0;

    for (let z = 0; z < zipFiles.length; z += 1) {
      const zipFile = zipFiles[z];
      totalSize += zipFile.size;
      onProgress?.(
        `Reading ZIP index for ${zipFile.name} (${z + 1}/${zipFiles.length}, skipping media)...`
      );
      const reader = new BlobReader(zipFile);
      const zipReader = new ZipReader(reader);
      try {
        const entries = await zipReader.getEntries();
        const tweetEntries = entries
          .filter(
            (entry: Entry): entry is FileEntry =>
              !entry.directory && TWEETS_JS_ENTRY_RE.test(entry.filename)
          )
          .sort((a, b) => compareTweetFilenames(a.filename, b.filename));

        for (let i = 0; i < tweetEntries.length; i += 1) {
          const entry = tweetEntries[i];
          onProgress?.(`Extracting ${entry.filename} (${i + 1}/${tweetEntries.length})...`);
          const content = await entry.getData(new TextWriter());
          chunks.push({ name: entry.filename, content });
        }
      } finally {
        await zipReader.close();
      }
    }

    if (chunks.length === 0) {
      throw new Error(
        "Could not find data/tweets.js (or tweets-part*.js) inside the selected .zip archive(s). If X gave you multiple ZIP parts, make sure you include the part containing data/."
      );
    }

    chunks.sort((a, b) => compareTweetFilenames(a.name, b.name));
    onProgress?.("Parsing tweets in browser memory...");
    const displayName =
      zipFiles.length === 1 ? zipFiles[0].name : `${zipFiles.length} ZIP archive parts`;
    return normalizeAndCollectTweets(chunks, displayName, totalSize);
  }

  const jsFiles = files
    .filter((f) => /\.(js|json)$/i.test(f.name))
    .sort((a, b) => compareTweetFilenames(a.name, b.name));

  if (jsFiles.length === 0) {
    throw new Error("Please select your Twitter/X .zip archive or extracted tweets.js / tweets-part*.js file(s).");
  }

  const totalSize = jsFiles.reduce((acc, f) => acc + f.size, 0);
  const chunks: Array<{ name: string; content: string }> = [];
  for (let i = 0; i < jsFiles.length; i += 1) {
    const f = jsFiles[i];
    onProgress?.(`Reading ${f.name} (${i + 1}/${jsFiles.length})...`);
    chunks.push({ name: f.name, content: await f.text() });
  }

  const displayName = jsFiles.length === 1 ? jsFiles[0].name : `${jsFiles.length} tweet part files`;
  return normalizeAndCollectTweets(chunks, displayName, totalSize);
}
