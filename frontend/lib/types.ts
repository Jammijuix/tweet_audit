export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:8000";

export const MAX_WINDOW_YEARS = 5;
// Tweets per streaming request; the backend splits these into LLM batches.
export const STREAM_CHUNK_SIZE = 20_000;

export type PersonaId =
  | "corporate"
  | "anti_cringe"
  | "naija_street"
  | "sfw"
  | "clumsy_takes";

export interface PersonaOption {
  id: PersonaId;
  label: string;
  tagline: string;
  flagsHint: string;
  keepsHint: string;
}

export const PERSONAS: PersonaOption[] = [
  {
    id: "corporate",
    label: "Corporate & Recruiter",
    tagline: "Recruiter-ready polish for career & public profiles.",
    flagsHint: "Hostile arguments, workplace rants, vulgarity, sensitive disclosures",
    keepsHint: "Technical discussions, harmless banter, milestones",
  },
  {
    id: "anti_cringe",
    label: "Anti-Cringe & Drama",
    tagline: "Clears out old teenage melodrama and awkward flexes.",
    flagsHint: "Relationship vents, edgy angst, attention-seeking rants",
    keepsHint: "Genuine humor, everyday thoughts, normal replies",
  },
  {
    id: "naija_street",
    label: "Naija Banter Safe",
    tagline: "Protects Pidgin & cruise while catching real harm.",
    flagsHint: "Tribalism, ethnic bigotry, doxxing, fraud, severe threats",
    keepsHint: "Lighthearted dragging, Pidgin slang, football banter",
  },
  {
    id: "sfw",
    label: "Safe For Work (SFW)",
    tagline: "Strict filter for explicit or suggestive posts.",
    flagsHint: "Sexually suggestive remarks, adult jokes, crude humor",
    keepsHint: "General humor and clean everyday conversations",
  },
  {
    id: "clumsy_takes",
    label: "Clumsy & Bad Takes",
    tagline: "Spots reckless hot takes and flawed arguments.",
    flagsHint: "Unverified conspiracy claims, aggressive generalizations",
    keepsHint: "Open curiosity, questions, nuanced viewpoints",
  },
];

export type TweetContext = "" | "reply" | "friend";

export interface ParsedTweet {
  id: string;
  full_text: string;
  created_at: string;
  timestampMs: number;
  isReply: boolean;
  /** Who the post talks to, so the model can tell banter from hostility. */
  context: TweetContext;
}

export interface FlaggedTweet {
  id: string;
  text: string;
  created_at: string;
  category: string | null;
  confidence: number;
  reason: string;
  tweet_url: string;
}

export type AuditStreamEvent =
  | {
      type: "batch";
      audited_ids: string[];
      failed_count: number;
      flagged_tweets: FlaggedTweet[];
      error?: string;
    }
  | { type: "done" }
  | { type: "fatal"; error: string };

export interface ArchiveSummary {
  archiveKey: string;
  sourceName: string;
  sourceSizeBytes: number;
  extractedFiles: string[];
  totalEntries: number;
  originalCount: number;
  retweetCount: number;
  replyCount: number;
  earliestDateIso: string | null;
  latestDateIso: string | null;
}

export interface LoadedSessionArchive {
  summary: ArchiveSummary;
  originalTweets: ParsedTweet[];
}

export type BackendStatus = "checking" | "online" | "offline";

export type SortOption = "confidence_desc" | "newest" | "oldest";

export type ThemeMode = "light" | "system" | "dark";
