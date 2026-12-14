export const TOPICS = [
  "ai-coding-agents",
  "typescript-fullstack",
  "linux-hardware",
  "hoyoverse-anime",
  "other",
] as const;

export const CAVEATS = ["unconfirmed", "tiny-post", "non-english"] as const;

export type Topic = (typeof TOPICS)[number];
export type Caveat = (typeof CAVEATS)[number];

export type Engagement = {
  likes?: number;
  reposts?: number;
  replies?: number;
  views?: number;
};

export type ItemInput = {
  title: string;
  url: string;
  author: string;
  summary: string;
  why_it_matters: string;
  topic: Topic;
  caveats?: Caveat[];
  caveat_note?: string;
  engagement?: Engagement;
  media_thumbnail_url?: string;
};

export type DigestInput = {
  date: string;
  generated_at?: string;
  items: ItemInput[];
  also_notable?: string | string[];
  short_day?: boolean;
  note?: string;
};

export const TOPICS_IN_ORDER: readonly Topic[] = TOPICS;

export const TOPIC_LABELS: Record<Topic, string> = {
  "ai-coding-agents": "AI coding agents",
  "typescript-fullstack": "TypeScript fullstack",
  "linux-hardware": "Linux & hardware",
  "hoyoverse-anime": "Hoyoverse & anime",
  other: "Other",
};

export const CAVEAT_LABELS: Record<Caveat, string> = {
  unconfirmed: "Unconfirmed",
  "tiny-post": "Tiny post",
  "non-english": "Non-English",
};

const TOPIC_SET = new Set<string>(TOPICS);
const CAVEAT_SET = new Set<string>(CAVEATS);

export function isTopic(value: string): value is Topic {
  return TOPIC_SET.has(value);
}

export function isCaveat(value: string): value is Caveat {
  return CAVEAT_SET.has(value);
}
