import type { Caveat, DigestInput, Engagement, Topic } from "./constants";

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

type JoinedDigestRow = {
  d_id: number;
  d_date: string;
  generated_at: string | null;
  also_notable: string | null;
  short_day: number;
  note: string | null;
  title: string | null;
  url: string | null;
  author: string | null;
  summary: string | null;
  why_it_matters: string | null;
  topic: Topic | null;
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

function hydrateJoined(rows: JoinedDigestRow[]): ViewDigest | null {
  const first = rows[0];
  if (!first) return null;
  const items: ViewItem[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.url === null) continue;
    items.push(
      toItem({
        title: row.title!,
        url: row.url,
        author: row.author!,
        summary: row.summary!,
        why_it_matters: row.why_it_matters!,
        topic: row.topic!,
        caveats: row.caveats,
        caveat_note: row.caveat_note,
        engagement: row.engagement,
        media_thumbnail_url: row.media_thumbnail_url,
        read_at: row.read_at,
        saved_at: row.saved_at,
      }),
    );
  }
  return {
    id: first.d_id,
    date: first.d_date,
    generatedAt: first.generated_at,
    alsoNotable: parseJson<string[]>(first.also_notable) ?? [],
    shortDay: first.short_day === 1,
    note: first.note,
    items,
  };
}

const JOINED_SELECT = `
  SELECT d.id AS d_id, d.date AS d_date, d.generated_at, d.also_notable, d.short_day, d.note,
         i.title, i.url, i.author, i.summary, i.why_it_matters, i.topic,
         i.caveats, i.caveat_note, i.engagement, i.media_thumbnail_url,
         s.read_at, s.saved_at
  FROM digests d
  LEFT JOIN items i ON i.digest_id = d.id
  LEFT JOIN item_state s ON s.url = i.url
`;

// Single D1 round-trip for Today (exact date or latest fallback + all items + read/saved state).
export async function getTodayOrLatestDigest(
  db: D1Database,
  today: string,
): Promise<ViewDigest | null> {
  const { results } = await db
    .prepare(
      `${JOINED_SELECT}
       WHERE d.id = COALESCE(
         (SELECT id FROM digests WHERE date = ?),
         (SELECT id FROM digests ORDER BY date DESC LIMIT 1)
       )
       ORDER BY i.position ASC`,
    )
    .bind(today)
    .all<JoinedDigestRow>();
  return hydrateJoined(results);
}

// Single D1 round-trip for a specific date.
export async function getDigestByDate(db: D1Database, date: string): Promise<ViewDigest | null> {
  const { results } = await db
    .prepare(`${JOINED_SELECT} WHERE d.date = ? ORDER BY i.position ASC`)
    .bind(date)
    .all<JoinedDigestRow>();
  return hydrateJoined(results);
}

// Single index-friendly scan on digests (no items JOIN).
export async function listArchive(db: D1Database): Promise<ArchiveDay[]> {
  const { results } = await db
    .prepare("SELECT date, short_day, item_count FROM digests ORDER BY date DESC")
    .all<{ date: string; short_day: number; item_count: number }>();
  return results.map((row) => ({
    date: row.date,
    itemCount: row.item_count,
    shortDay: row.short_day === 1,
  }));
}

// Uses partial index idx_item_state_saved to read only saved entries.
export async function listSaved(db: D1Database): Promise<Array<ViewItem & { date: string }>> {
  const { results } = await db
    .prepare(
      `SELECT i.title, i.url, i.author, i.summary, i.why_it_matters, i.topic,
              i.caveats, i.caveat_note, i.engagement, i.media_thumbnail_url,
              s.read_at, s.saved_at, d.date AS date
       FROM item_state s
       JOIN items i ON i.url = s.url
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

function itemInsert(
  db: D1Database,
  digestId: number,
  item: DigestInput["items"][number],
  position: number,
) {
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
  const itemCount = digest.items.length;
  const existing = await db
    .prepare("SELECT id FROM digests WHERE date = ?")
    .bind(digest.date)
    .first<{ id: number }>();

  if (!existing) {
    const inserted = await db
      .prepare(
        `INSERT INTO digests (date, generated_at, also_notable, short_day, note, item_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id`,
      )
      .bind(
        digest.date,
        digest.generated_at ?? null,
        notableJson(digest),
        digest.short_day ? 1 : 0,
        digest.note ?? null,
        itemCount,
        now,
        now,
      )
      .first<{ id: number }>();
    if (!inserted) throw new Error("Failed to store digest");
    await db.batch(
      digest.items.map((item, position) => itemInsert(db, inserted.id, item, position)),
    );
    return { id: inserted.id, itemCount, created: true };
  }

  await db.batch([
    db
      .prepare(
        `UPDATE digests
         SET generated_at = ?, also_notable = ?, short_day = ?, note = ?, item_count = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        digest.generated_at ?? null,
        notableJson(digest),
        digest.short_day ? 1 : 0,
        digest.note ?? null,
        itemCount,
        now,
        existing.id,
      ),
    db.prepare("DELETE FROM items WHERE digest_id = ?").bind(existing.id),
    ...digest.items.map((item, position) => itemInsert(db, existing.id, item, position)),
  ]);
  return { id: existing.id, itemCount, created: false };
}

export type StateToggleResult = {
  ok: boolean;
  read: boolean;
  saved: boolean;
};

// Single D1 round-trip for toggling read state.
export async function setRead(
  db: D1Database,
  url: string,
  read: boolean,
): Promise<StateToggleResult> {
  if (!url) return { ok: false, read: false, saved: false };
  if (read) {
    const now = new Date().toISOString();
    const row = await db
      .prepare(
        `INSERT INTO item_state (url, read_at, saved_at)
         SELECT ?, ?, NULL WHERE EXISTS (SELECT 1 FROM items WHERE url = ?)
         ON CONFLICT(url) DO UPDATE SET read_at = excluded.read_at
         RETURNING read_at, saved_at`,
      )
      .bind(url, now, url)
      .first<{ read_at: string | null; saved_at: string | null }>();
    if (!row) return { ok: false, read: false, saved: false };
    return { ok: true, read: row.read_at !== null, saved: row.saved_at !== null };
  }

  const [existsRes, , , stateRes] = await db.batch([
    db.prepare("SELECT 1 AS ok FROM items WHERE url = ? LIMIT 1").bind(url),
    db.prepare("UPDATE item_state SET read_at = NULL WHERE url = ?").bind(url),
    db
      .prepare("DELETE FROM item_state WHERE url = ? AND read_at IS NULL AND saved_at IS NULL")
      .bind(url),
    db.prepare("SELECT read_at, saved_at FROM item_state WHERE url = ?").bind(url),
  ]);
  if (!existsRes?.results.length) return { ok: false, read: false, saved: false };
  const row = stateRes?.results[0] as { read_at: string | null; saved_at: string | null } | undefined;
  return { ok: true, read: row?.read_at != null, saved: row?.saved_at != null };
}

// Single D1 round-trip for toggling saved state.
export async function setSaved(
  db: D1Database,
  url: string,
  saved: boolean,
): Promise<StateToggleResult> {
  if (!url) return { ok: false, read: false, saved: false };
  if (saved) {
    const now = new Date().toISOString();
    const row = await db
      .prepare(
        `INSERT INTO item_state (url, read_at, saved_at)
         SELECT ?, NULL, ? WHERE EXISTS (SELECT 1 FROM items WHERE url = ?)
         ON CONFLICT(url) DO UPDATE SET saved_at = excluded.saved_at
         RETURNING read_at, saved_at`,
      )
      .bind(url, now, url)
      .first<{ read_at: string | null; saved_at: string | null }>();
    if (!row) return { ok: false, read: false, saved: false };
    return { ok: true, read: row.read_at !== null, saved: row.saved_at !== null };
  }

  const [existsRes, , , stateRes] = await db.batch([
    db.prepare("SELECT 1 AS ok FROM items WHERE url = ? LIMIT 1").bind(url),
    db.prepare("UPDATE item_state SET saved_at = NULL WHERE url = ?").bind(url),
    db
      .prepare("DELETE FROM item_state WHERE url = ? AND read_at IS NULL AND saved_at IS NULL")
      .bind(url),
    db.prepare("SELECT read_at, saved_at FROM item_state WHERE url = ?").bind(url),
  ]);
  if (!existsRes?.results.length) return { ok: false, read: false, saved: false };
  const row = stateRes?.results[0] as { read_at: string | null; saved_at: string | null } | undefined;
  return { ok: true, read: row?.read_at != null, saved: row?.saved_at != null };
}
