import { z } from "zod";

const TOPICS = [
  "ai-coding-agents",
  "typescript-fullstack",
  "linux-hardware",
  "hoyoverse-anime",
  "other",
] as const;

const CAVEATS = ["unconfirmed", "tiny-post", "non-english"] as const;

const STATUS_URL =
  /^https:\/\/(www\.)?(x\.com|twitter\.com)\/[A-Za-z0-9_]{1,15}\/status\/[0-9]{1,25}\/?(\?[A-Za-z0-9._~%=&-]*)?$/;

const HANDLE = /^[A-Za-z0-9_]{1,15}$/;

const HTTPS_URL = /^https:\/\/\S+$/;

export const topicSchema = z.enum(TOPICS);
export const caveatSchema = z.enum(CAVEATS);

const nonEmpty = (max: number) => z.string().trim().min(1).max(max);

function sentenceCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const endings = trimmed.match(/[.!?]+(?=\s|$)/g);
  return endings ? endings.length : 1;
}

function isRealDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const engagementSchema = z
  .strictObject({
    likes: z.number().int().nonnegative().optional(),
    reposts: z.number().int().nonnegative().optional(),
    replies: z.number().int().nonnegative().optional(),
    views: z.number().int().nonnegative().optional(),
  })
  .meta({ description: "Public counts from the post. All counts are optional." });

export const itemSchema = z
  .strictObject({
    title: nonEmpty(200).meta({ description: "Short title for the post." }),
    url: z
      .string()
      .regex(STATUS_URL)
      .meta({
        description:
          "https status URL on x.com or twitter.com (optional www, optional query).",
      }),
    author: z
      .string()
      .regex(HANDLE)
      .meta({ description: "Handle without the @." }),
    summary: nonEmpty(1000)
      .refine((value) => {
        const count = sentenceCount(value);
        return count >= 1 && count <= 3;
      }, "summary must be 1-3 sentences")
      .meta({ description: "One to three sentences. Sentence count is enforced by zod." }),
    why_it_matters: nonEmpty(280)
      .regex(/^[^\r\n]+$/)
      .meta({ description: "One line on why this post is in the digest." }),
    topic: topicSchema.meta({ description: "One topic tag." }),
    caveats: z
      .array(caveatSchema)
      .min(1)
      .max(3)
      .optional()
      .meta({ description: "Structured caveats. Omit when there are none." }),
    caveat_note: nonEmpty(280)
      .optional()
      .meta({ description: "Free-text caveat, shown next to the badges." }),
    engagement: engagementSchema.optional(),
    media_thumbnail_url: z
      .string()
      .regex(HTTPS_URL)
      .max(2000)
      .optional()
      .meta({ description: "https thumbnail. Hidden in the reader unless images are opted in." }),
  })
  .meta({ description: "One curated post." });

const notable = nonEmpty(280);

export const digestSchema = z
  .strictObject({
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine(isRealDate, "date must be a real calendar day")
      .meta({ description: "Manila calendar day, YYYY-MM-DD." }),
    generated_at: z.iso
      .datetime({ offset: true })
      .optional()
      .meta({ description: "When the digest was assembled, ISO 8601." }),
    items: z.array(itemSchema).min(1).max(10),
    also_notable: z
      .union([notable, z.array(notable).min(1).max(20)])
      .optional()
      .meta({ description: "Extra mentions that are not full items. A string or a list." }),
    short_day: z
      .boolean()
      .optional()
      .meta({ description: "True when the curator intentionally kept the day short." }),
    note: nonEmpty(2000).optional().meta({ description: "Note for the whole day." }),
  })
  .superRefine((digest, ctx) => {
    const urls = digest.items.map((item) => item.url);
    if (new Set(urls).size !== urls.length) {
      ctx.addIssue({
        code: "custom",
        message: "item urls must be unique within the digest",
        path: ["items"],
      });
    }
  })
  .meta({
    title: "Digest",
    description: "One morning digest of curated X posts for a single Manila day.",
  });

export type DigestInput = z.infer<typeof digestSchema>;
export type ItemInput = z.infer<typeof itemSchema>;
export type Topic = z.infer<typeof topicSchema>;
export type Caveat = z.infer<typeof caveatSchema>;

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

export function isTopic(value: string): value is Topic {
  return (TOPICS as readonly string[]).includes(value);
}
