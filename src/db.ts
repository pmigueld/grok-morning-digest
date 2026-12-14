import type { Caveat, DigestInput, Topic } from "./schema";

export type Engagement = {
  likes?: number;
  reposts?: number;
  replies?: number;
  views?: number;
};

export type ViewItem = {
  title: string;
  url: string;
  author: string;
  summary: string;
  whyItMatters: string;
  topic: Topic;
  caveats: Caveat[];
  caveatNote: string | null;
  engagement: Engagement | null;
  thumbnailUrl: string | null;
  read: boolean;
  saved: boolean;
};

export type ViewDigest = {
  id: number;
  date: string;
  generatedAt: string | null;
  alsoNotable: string[];
  shortDay: boolean;
  note: string | null;
  items: ViewItem[];
};

export type ArchiveDay = {
  date: string;
  itemCount: number;
  shortDay: boolean;
};

type ItemRow = {
  title: string;
  url: string;
  author: string;
  summary: string;
  why_it_matters: string;
  topic: Topic;
  caveats: string | null;
  caveat_note: string | null;
  engagement: string | null;
  media_thumbnail_url: string | null;
  read_at: string | null;
  saved_at: string | null;
};

function parseJson<T>(value: string | null): T | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function toItem(row: ItemRow): ViewItem {
  return {
    title: row.title,
    url: row.url,
    author: row.author,
    summary: row.summary,
    whyItMatters: row.why_it_matters,
    topic: row.topic,
    caveats: parseJson<Caveat[]>(row.caveats) ?? [],
    caveatNote: row.caveat_note,
    engagement: parseJson<Engagement>(row.engagement),
    thumbnailUrl: row.media_thumbnail_url,
    read: row.read_at !== null,
    saved: row.saved_at !== null,
  };
}

const ITEM_SELECT = `
  SELECT i.title, i.url, i.author, i.summary, i.why_it_matters, i.topic,
         i.caveats, i.caveat_note, i.engagement, i.media_thumbnail_url,
         s.read_at, s.saved_at
  FROM items i
  LEFT JOIN item_state s ON s.url = i.url
`;

async function itemsForDigest(db: D1Database, digestId: number): Promise<ViewItem[]> {
  const { results } = await db
    .prepare(`${ITEM_SELECT} WHERE i.digest_id = ? ORDER BY i.position ASC`)
    .bind(digestId)
    .all<ItemRow>();
  return results.map(toItem);
}

type DigestRow = {
  id: number;
  date: string;
  generated_at: string | null;
  also_notable: string | null;
  short_day: number;
  note: string | null;
};

async function hydrate(db: D1Database, row: DigestRow): Promise<ViewDigest> {
  const notable = parseJson<string[]>(row.also_notable) ?? [];
  return {
    id: row.id,
    date: row.date,
    generatedAt: row.generated_at,
    alsoNotable: notable,
    shortDay: row.short_day === 1,
    note: row.note,
    items: await itemsForDigest(db, row.id),
  };
}

export async function getDigestByDate(db: D1Database, date: string): Promise<ViewDigest | null> {
  const row = await db
    .prepare(
      "SELECT id, date, generated_at, also_notable, short_day, note FROM digests WHERE date = ?",
    )
    .bind(date)
    .first<DigestRow>();
  return row ? hydrate(db, row) : null;
}

export async function getLatestDigest(db: D1Database): Promise<ViewDigest | null> {
  const row = await db
    .prepare(
      "SELECT id, date, generated_at, also_notable, short_day, note FROM digests ORDER BY date DESC LIMIT 1",
    )
    .first<DigestRow>();
  return row ? hydrate(db, row) : null;
}

export async function listArchive(db: D1Database): Promise<ArchiveDay[]> {
  const { results } = await db
    .prepare(
      `SELECT d.date AS date, d.short_day AS short_day, COUNT(i.id) AS item_count
       FROM digests d
       LEFT JOIN items i ON i.digest_id = d.id
       GROUP BY d.id
       ORDER BY d.date DESC`,
    )
    .all<{ date: string; short_day: number; item_count: number }>();
  return results.map((row) => ({
    date: row.date,
    itemCount: row.item_count,
    shortDay: row.short_day === 1,
  }));
}

export async function listSaved(db: D1Database): Promise<Array<ViewItem & { date: string }>> {
  const { results } = await db
    .prepare(
      `SELECT i.title, i.url, i.author, i.summary, i.why_it_matters, i.topic,
              i.caveats, i.caveat_note, i.engagement, i.media_thumbnail_url,
              s.read_at, s.saved_at, d.date AS date
       FROM items i
       JOIN item_state s ON s.url = i.url
       JOIN digests d ON d.id = i.digest_id
       WHERE s.saved_at IS NOT NULL
       ORDER BY s.saved_at DESC, d.date DESC`,
    )
    .all<ItemRow & { date: string }>();
  return results.map((row) => ({ ...toItem(row), date: row.date }));
}

function notableJson(digest: DigestInput): string | null {
  if (digest.also_notable === undefined) return null;
  const list = Array.isArray(digest.also_notable) ? digest.also_notable : [digest.also_notable];
  return JSON.stringify(list);
}

function itemInsert(db: D1Database, digestId: number, item: DigestInput["items"][number], position: number) {
  return db
    .prepare(
      `INSERT INTO items (
         digest_id, position, title, url, author, summary, why_it_matters, topic,
         caveats, caveat_note, engagement, media_thumbnail_url
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      digestId,
      position,
      item.title,
      item.url,
      item.author,
      item.summary,
      item.why_it_matters,
      item.topic,
      item.caveats ? JSON.stringify(item.caveats) : null,
      item.caveat_note ?? null,
      item.engagement ? JSON.stringify(item.engagement) : null,
      item.media_thumbnail_url ?? null,
    );
}

export async function upsertDigest(
  db: D1Database,
  digest: DigestInput,
): Promise<{ id: number; itemCount: number; created: boolean }> {
  const now = new Date().toISOString();
  const existing = await db
    .prepare("SELECT id FROM digests WHERE date = ?")
    .bind(digest.date)
    .first<{ id: number }>();

  if (!existing) {
    const inserted = await db
      .prepare(
        `INSERT INTO digests (date, generated_at, also_notable, short_day, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         RETURNING id`,
      )
      .bind(
        digest.date,
        digest.generated_at ?? null,
        notableJson(digest),
        digest.short_day ? 1 : 0,
        digest.note ?? null,
        now,
        now,
      )
      .first<{ id: number }>();
    if (!inserted) throw new Error("Failed to store digest");
    await db.batch(
      digest.items.map((item, position) => itemInsert(db, inserted.id, item, position)),
    );
    return { id: inserted.id, itemCount: digest.items.length, created: true };
  }

  await db.batch([
    db
      .prepare(
        `UPDATE digests
         SET generated_at = ?, also_notable = ?, short_day = ?, note = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        digest.generated_at ?? null,
        notableJson(digest),
        digest.short_day ? 1 : 0,
        digest.note ?? null,
        now,
        existing.id,
      ),
    db.prepare("DELETE FROM items WHERE digest_id = ?").bind(existing.id),
    ...digest.items.map((item, position) => itemInsert(db, existing.id, item, position)),
  ]);
  return { id: existing.id, itemCount: digest.items.length, created: false };
}

async function itemExists(db: D1Database, url: string): Promise<boolean> {
  const row = await db.prepare("SELECT 1 AS ok FROM items WHERE url = ?").bind(url).first();
  return row !== null;
}

export async function setRead(db: D1Database, url: string, read: boolean): Promise<boolean> {
  if (!(await itemExists(db, url))) return false;
  await applyState(db, url, { read });
  return true;
}

export async function setSaved(db: D1Database, url: string, saved: boolean): Promise<boolean> {
  if (!(await itemExists(db, url))) return false;
  await applyState(db, url, { saved });
  return true;
}

async function applyState(
  db: D1Database,
  url: string,
  patch: { read?: boolean; saved?: boolean },
): Promise<void> {
  const existing = await db
    .prepare("SELECT read_at, saved_at FROM item_state WHERE url = ?")
    .bind(url)
    .first<{ read_at: string | null; saved_at: string | null }>();
  let readAt = existing?.read_at ?? null;
  let savedAt = existing?.saved_at ?? null;
  const now = new Date().toISOString();
  if (patch.read === true) readAt = now;
  if (patch.read === false) readAt = null;
  if (patch.saved === true) savedAt = now;
  if (patch.saved === false) savedAt = null;
  if (!readAt && !savedAt) {
    if (existing) await db.prepare("DELETE FROM item_state WHERE url = ?").bind(url).run();
    return;
  }
  await db
    .prepare(
      `INSERT INTO item_state (url, read_at, saved_at) VALUES (?, ?, ?)
       ON CONFLICT(url) DO UPDATE SET read_at = excluded.read_at, saved_at = excluded.saved_at`,
    )
    .bind(url, readAt, savedAt)
    .run();
}
