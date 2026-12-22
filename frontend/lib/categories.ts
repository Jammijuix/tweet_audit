import type { FlaggedTweet, Priority } from "./types";

interface CategoryStyle {
  label: string;
  /** Red is kept for the serious ones. */
  className: string;
  /** Used for older results, which were saved without a priority. */
  priority: Priority;
  /** Matches the free-text labels in older results. */
  legacy: RegExp;
}

const RED = "bg-red-500/12 text-red-700 dark:text-red-300";
const ORANGE = "bg-orange-500/15 text-orange-800 dark:text-orange-300";

// Order matters for older labels: the first match wins.
const CATEGORIES: Record<string, CategoryStyle> = {
  hate: { label: "Hate", className: RED, priority: "high", legacy: /hate|trib|ethnic|racis|bigot|discrimin|sexis|homoph/ },
  threat: { label: "Threat", className: RED, priority: "high", legacy: /threat|violen/ },
  sexual_harassment: { label: "Sexual harassment", className: RED, priority: "high", legacy: /sexual_harass/ },
  fraud: { label: "Fraud", className: RED, priority: "high", legacy: /fraud|scam/ },
  private_info: { label: "Private info", className: RED, priority: "high", legacy: /dox|private|confidential/ },
  bullying: { label: "Bullying", className: ORANGE, priority: "medium", legacy: /bully|harass|insult|toxic|attack|hostil|argument/ },
  work_risk: { label: "Work risk", className: ORANGE, priority: "medium", legacy: /work|employer|profession|dishonest|misconduct/ },
  sexual: { label: "Sexual", className: "bg-pink-500/15 text-pink-800 dark:text-pink-300", priority: "medium", legacy: /sex|nsfw|suggestive|explicit|innuendo/ },
  profanity: { label: "Profanity", className: "bg-yellow-400/25 text-yellow-900 dark:text-yellow-200", priority: "low", legacy: /profan|vulgar|swear|crude/ },
  false_claim: { label: "False claim", className: "bg-blue-500/12 text-blue-800 dark:text-blue-300", priority: "medium", legacy: /claim|misinfo|conspir|generali/ },
  drama: { label: "Drama", className: "bg-purple-500/12 text-purple-800 dark:text-purple-300", priority: "low", legacy: /drama|cring|oversh|angst|brag|rant|relationship|attention|disclosure/ },
  other: { label: "Other", className: "bg-[var(--surface-raised)] text-[var(--text-secondary)]", priority: "low", legacy: /./ },
};

export function categoryOf(tweet: FlaggedTweet): string {
  const raw = (tweet.category ?? "").toLowerCase();
  if (Object.hasOwn(CATEGORIES, raw)) return raw;
  return Object.keys(CATEGORIES).find((key) => CATEGORIES[key].legacy.test(raw)) ?? "other";
}

export function categoryStyle(category: string): CategoryStyle {
  return CATEGORIES[category] ?? CATEGORIES.other;
}

export function priorityOf(tweet: FlaggedTweet): Priority {
  return tweet.priority ?? categoryStyle(categoryOf(tweet)).priority;
}
