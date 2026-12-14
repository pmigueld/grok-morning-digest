import {
  isCaveat,
  isTopic,
  type Caveat,
  type DigestInput,
  type Engagement,
  type ItemInput,
} from "./constants";

export type ValidationIssue = {
  code: string;
  message: string;
  path: Array<string | number>;
};

export type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; issues: ValidationIssue[] };

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_OFFSET_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const STATUS_URL_RE =
  /^https:\/\/(www\.)?(x\.com|twitter\.com)\/[A-Za-z0-9_]{1,15}\/status\/[0-9]{1,25}\/?(\?[A-Za-z0-9._~%=&-]*)?$/;
const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;
const HTTPS_URL_RE = /^https:\/\/\S+$/;
const SINGLE_LINE_RE = /^[^\r\n]+$/;

const DIGEST_KEYS = new Set([
  "date",
  "generated_at",
  "items",
  "also_notable",
  "short_day",
  "note",
]);
const ITEM_KEYS = new Set([
  "title",
  "url",
  "author",
  "summary",
  "why_it_matters",
  "topic",
  "caveats",
  "caveat_note",
  "engagement",
  "media_thumbnail_url",
]);
const ENGAGEMENT_KEYS = new Set(["likes", "reposts", "replies", "views"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRealYmd(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isRealDate(value: string): boolean {
  const match = DATE_RE.exec(value);
  if (!match) return false;
  return isRealYmd(Number(match[1]), Number(match[2]), Number(match[3]));
}

function isValidIsoDateTime(value: string): boolean {
  const match = ISO_DATETIME_OFFSET_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  return isRealYmd(year, month, day) && hour <= 23 && minute <= 59 && second <= 59;
}

function sentenceCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const endings = trimmed.match(/[.!?]+(?=\s|$)/g);
  return endings ? endings.length : 1;
}

function checkUnknownKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>,
  path: Array<string | number>,
  issues: ValidationIssue[],
) {
  const unknown: string[] = [];
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) unknown.push(key);
  }
  if (unknown.length > 0) {
    issues.push({
      code: "unrecognized_keys",
      message: `Unrecognized key(s): ${unknown.join(", ")}`,
      path,
    });
  }
}

function checkNonEmptyString(
  value: unknown,
  max: number,
  path: Array<string | number>,
  issues: ValidationIssue[],
): string | null {
  if (typeof value !== "string") {
    issues.push({ code: "invalid_type", message: "Expected string", path });
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length < 1) {
    issues.push({ code: "too_small", message: "String must contain at least 1 character", path });
    return null;
  }
  if (trimmed.length > max) {
    issues.push({
      code: "too_big",
      message: `String must contain at most ${max} characters`,
      path,
    });
    return null;
  }
  return trimmed;
}

function validateEngagement(
  value: unknown,
  path: Array<string | number>,
  issues: ValidationIssue[],
): Engagement | undefined {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) {
    issues.push({ code: "invalid_type", message: "Expected object", path });
    return undefined;
  }
  checkUnknownKeys(value, ENGAGEMENT_KEYS, path, issues);
  const out: Engagement = {};
  for (const key of ["likes", "reposts", "replies", "views"] as const) {
    const raw = value[key];
    if (raw === undefined) continue;
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) {
      issues.push({
        code: "invalid_type",
        message: "Expected non-negative integer",
        path: [...path, key],
      });
    } else {
      out[key] = raw;
    }
  }
  return out;
}

function validateItem(
  raw: unknown,
  index: number,
  issues: ValidationIssue[],
): ItemInput | null {
  const basePath: Array<string | number> = ["items", index];
  if (!isPlainObject(raw)) {
    issues.push({ code: "invalid_type", message: "Expected object", path: basePath });
    return null;
  }
  checkUnknownKeys(raw, ITEM_KEYS, basePath, issues);

  const title = checkNonEmptyString(raw.title, 200, [...basePath, "title"], issues);

  let url: string | null = null;
  if (typeof raw.url !== "string" || !STATUS_URL_RE.test(raw.url)) {
    issues.push({
      code: "invalid_string",
      message: "Invalid status URL",
      path: [...basePath, "url"],
    });
  } else {
    url = raw.url;
  }

  let author: string | null = null;
  if (typeof raw.author !== "string" || !HANDLE_RE.test(raw.author)) {
    issues.push({
      code: "invalid_string",
      message: "Invalid author handle",
      path: [...basePath, "author"],
    });
  } else {
    author = raw.author;
  }

  const summary = checkNonEmptyString(raw.summary, 1000, [...basePath, "summary"], issues);
  if (summary !== null) {
    const count = sentenceCount(summary);
    if (count < 1 || count > 3) {
      issues.push({
        code: "custom",
        message: "summary must be 1-3 sentences",
        path: [...basePath, "summary"],
      });
    }
  }

  const why = checkNonEmptyString(
    raw.why_it_matters,
    280,
    [...basePath, "why_it_matters"],
    issues,
  );
  if (why !== null && !SINGLE_LINE_RE.test(why)) {
    issues.push({
      code: "invalid_string",
      message: "why_it_matters must be a single line",
      path: [...basePath, "why_it_matters"],
    });
  }

  let topic: ItemInput["topic"] | null = null;
  if (typeof raw.topic !== "string" || !isTopic(raw.topic)) {
    issues.push({
      code: "invalid_value",
      message: "Invalid topic",
      path: [...basePath, "topic"],
    });
  } else {
    topic = raw.topic;
  }

  let caveats: Caveat[] | undefined;
  if (raw.caveats !== undefined) {
    if (!Array.isArray(raw.caveats)) {
      issues.push({
        code: "invalid_type",
        message: "Expected array",
        path: [...basePath, "caveats"],
      });
    } else if (raw.caveats.length < 1 || raw.caveats.length > 3) {
      issues.push({
        code: raw.caveats.length < 1 ? "too_small" : "too_big",
        message: "caveats must contain 1-3 items",
        path: [...basePath, "caveats"],
      });
    } else {
      caveats = [];
      for (let i = 0; i < raw.caveats.length; i++) {
        const entry = raw.caveats[i];
        if (typeof entry !== "string" || !isCaveat(entry)) {
          issues.push({
            code: "invalid_value",
            message: "Invalid caveat",
            path: [...basePath, "caveats", i],
          });
        } else {
          caveats.push(entry);
        }
      }
    }
  }

  let caveatNote: string | undefined;
  if (raw.caveat_note !== undefined) {
    const parsed = checkNonEmptyString(raw.caveat_note, 280, [...basePath, "caveat_note"], issues);
    if (parsed !== null) caveatNote = parsed;
  }

  const engagement = validateEngagement(raw.engagement, [...basePath, "engagement"], issues);

  let thumbnailUrl: string | undefined;
  if (raw.media_thumbnail_url !== undefined) {
    if (
      typeof raw.media_thumbnail_url !== "string" ||
      raw.media_thumbnail_url.length > 2000 ||
      !HTTPS_URL_RE.test(raw.media_thumbnail_url)
    ) {
      issues.push({
        code: "invalid_string",
        message: "Invalid https thumbnail URL",
        path: [...basePath, "media_thumbnail_url"],
      });
    } else {
      thumbnailUrl = raw.media_thumbnail_url;
    }
  }

  if (!title || !url || !author || !summary || !why || !topic) return null;
  const item: ItemInput = {
    title,
    url,
    author,
    summary,
    why_it_matters: why,
    topic,
  };
  if (caveats !== undefined) item.caveats = caveats;
  if (caveatNote !== undefined) item.caveat_note = caveatNote;
  if (engagement !== undefined) item.engagement = engagement;
  if (thumbnailUrl !== undefined) item.media_thumbnail_url = thumbnailUrl;
  return item;
}

export function validateDigest(input: unknown): ValidationResult<DigestInput> {
  const issues: ValidationIssue[] = [];
  if (!isPlainObject(input)) {
    return {
      success: false,
      issues: [{ code: "invalid_type", message: "Expected object", path: [] }],
    };
  }

  checkUnknownKeys(input, DIGEST_KEYS, [], issues);

  let date = "";
  if (typeof input.date !== "string" || !DATE_RE.test(input.date)) {
    issues.push({ code: "invalid_string", message: "Expected YYYY-MM-DD", path: ["date"] });
  } else if (!isRealDate(input.date)) {
    issues.push({
      code: "custom",
      message: "date must be a real calendar day",
      path: ["date"],
    });
  } else {
    date = input.date;
  }

  let generatedAt: string | undefined;
  if (input.generated_at !== undefined) {
    if (typeof input.generated_at !== "string" || !isValidIsoDateTime(input.generated_at)) {
      issues.push({
        code: "invalid_string",
        message: "Expected ISO 8601 datetime with offset",
        path: ["generated_at"],
      });
    } else {
      generatedAt = input.generated_at;
    }
  }

  const items: ItemInput[] = [];
  if (!Array.isArray(input.items)) {
    issues.push({ code: "invalid_type", message: "Expected array", path: ["items"] });
  } else if (input.items.length < 1 || input.items.length > 10) {
    issues.push({
      code: input.items.length < 1 ? "too_small" : "too_big",
      message: "items must contain 1-10 items",
      path: ["items"],
    });
  } else {
    const seenUrls = new Set<string>();
    let duplicateUrl = false;
    for (let i = 0; i < input.items.length; i++) {
      const parsed = validateItem(input.items[i], i, issues);
      if (parsed) {
        if (seenUrls.has(parsed.url)) duplicateUrl = true;
        seenUrls.add(parsed.url);
        items.push(parsed);
      }
    }
    if (duplicateUrl) {
      issues.push({
        code: "custom",
        message: "item urls must be unique within the digest",
        path: ["items"],
      });
    }
  }

  let alsoNotable: string | string[] | undefined;
  if (input.also_notable !== undefined) {
    if (typeof input.also_notable === "string") {
      const parsed = checkNonEmptyString(input.also_notable, 280, ["also_notable"], issues);
      if (parsed !== null) alsoNotable = parsed;
    } else if (Array.isArray(input.also_notable)) {
      if (input.also_notable.length < 1 || input.also_notable.length > 20) {
        issues.push({
          code: input.also_notable.length < 1 ? "too_small" : "too_big",
          message: "also_notable must contain 1-20 entries",
          path: ["also_notable"],
        });
      } else {
        const list: string[] = [];
        for (let i = 0; i < input.also_notable.length; i++) {
          const entry = checkNonEmptyString(
            input.also_notable[i],
            280,
            ["also_notable", i],
            issues,
          );
          if (entry !== null) list.push(entry);
        }
        alsoNotable = list;
      }
    } else {
      issues.push({
        code: "invalid_union",
        message: "Expected string or array of strings",
        path: ["also_notable"],
      });
    }
  }

  let shortDay: boolean | undefined;
  if (input.short_day !== undefined) {
    if (typeof input.short_day !== "boolean") {
      issues.push({ code: "invalid_type", message: "Expected boolean", path: ["short_day"] });
    } else {
      shortDay = input.short_day;
    }
  }

  let note: string | undefined;
  if (input.note !== undefined) {
    const parsed = checkNonEmptyString(input.note, 2000, ["note"], issues);
    if (parsed !== null) note = parsed;
  }

  if (issues.length > 0) return { success: false, issues };

  const data: DigestInput = { date, items };
  if (generatedAt !== undefined) data.generated_at = generatedAt;
  if (alsoNotable !== undefined) data.also_notable = alsoNotable;
  if (shortDay !== undefined) data.short_day = shortDay;
  if (note !== undefined) data.note = note;
  return { success: true, data };
}
