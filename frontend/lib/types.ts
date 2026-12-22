export const MAX_WINDOW_YEARS = 5;
// Tweets per streaming request; the backend splits these into LLM batches.
export const STREAM_CHUNK_SIZE = 20_000;

export type PersonaId =
  | "corporate"
  | "anti_cringe"
  | "naija_street"
  | "sfw"
  | "clumsy_takes"
  | "custom";

/** Names a set of saved results. Every custom wish has its own. */
export type ResultsId = PersonaId | `custom_${string}`;

export interface CustomRules {
  flag: string[];
  keep: string[];
}

export interface PersonaOption {
  id: PersonaId;
  label: string;
  tagline: string;
}

export const PERSONAS: PersonaOption[] = [
  {
    id: "corporate",
    label: "My work and career",
    tagline: "What would clients, employers and people in your field think?",
  },
  {
    id: "sfw",
    label: "Safe to open at work",
    tagline: "Finds sexual posts, strong swearing and graphic content.",
  },
  {
    id: "anti_cringe",
    label: "Old drama and cringe",
    tagline: "Finds heartbreak posts, angst and awkward bragging.",
  },
  {
    id: "naija_street",
    label: "Only real harm",
    tagline: "Leaves jokes, banter and strong opinions alone. Finds hate, threats and fraud.",
  },
  {
    id: "clumsy_takes",
    label: "Bad takes",
    tagline: "Finds false claims and reckless generalisations.",
  },
  {
    id: "custom",
    label: "Custom",
    tagline: "You decide. Say it in your own words, in any language.",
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

export type Priority = "high" | "medium" | "low";

export interface FlaggedTweet {
  id: string;
  text: string;
  created_at: string;
  category: string | null;
  confidence: number;
  /** Missing on results saved before priorities existed. */
  priority?: Priority;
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

export type SortOption = "confidence_desc" | "newest" | "oldest";

export type ThemeMode = "light" | "system" | "dark";
