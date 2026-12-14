import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { Context } from "hono";
import { digestSchema } from "./schema";
import { ingestAuthorized, requireUiAccess } from "./auth";
import {
  getDigestByDate,
  getLatestDigest,
  listArchive,
  listSaved,
  setRead,
  setSaved,
  upsertDigest,
} from "./db";
import type { Env } from "./env";
import {
  ArchiveList,
  DigestBody,
  EmptyToday,
  Layout,
  Missing,
  SavedList,
  type Appearance,
  type PagePrefs,
} from "./pages";
import { isTopic } from "./schema";
import { formatManilaDay, manilaToday } from "./time";
import css from "./style.css";

const app = new Hono<{ Bindings: Env }>();

app.use("*", async (c, next) => {
  await next();
  c.header("x-content-type-options", "nosniff");
  c.header("referrer-policy", "no-referrer");
  c.header("x-frame-options", "DENY");
});

app.use("*", async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (path === "/api/health" || path === "/api/digests") return next();
  const denied = await requireUiAccess(c);
  if (denied) return denied;
  return next();
});

app.get("/style.css", (c) =>
  c.body(css, 200, {
    "content-type": "text/css; charset=utf-8",
    "cache-control": "no-cache",
  }),
);

app.get("/api/health", (c) => c.json({ ok: true }));

app.post("/api/digests", async (c) => {
  const allowed = await ingestAuthorized(c.req.header("authorization"), c.env.INGEST_TOKEN);
  if (!allowed) return c.json({ error: "unauthorized" }, 401);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      {
        error: "invalid_digest",
        issues: [{ code: "custom", message: "Request body must be JSON", path: [] }],
      },
      400,
    );
  }

  const parsed = digestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "invalid_digest", issues: parsed.error.issues }, 400);
  }

  const stored = await upsertDigest(c.env.DB, parsed.data);
  return c.json(
    { id: stored.id, item_count: stored.itemCount },
    stored.created ? 201 : 200,
  );
});

function currentPath(c: Context): string {
  const url = new URL(c.req.url);
  return url.pathname + url.search;
}

function safeNext(value: string | undefined, fallback: string): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }
  if (!/^\/[A-Za-z0-9\-._~/?=&%]*$/.test(value)) return fallback;
  return value;
}

function prefsOf(c: Context, next: string): PagePrefs {
  const themeCookie = getCookie(c, "theme");
  const theme: Appearance =
    themeCookie === "light" || themeCookie === "dark" || themeCookie === "system"
      ? themeCookie
      : "system";
  return {
    theme,
    eink: getCookie(c, "eink") === "1",
    thumbs: getCookie(c, "thumbs") === "1",
    next,
  };
}

function page(c: Context, status: 200 | 404, node: ReturnType<typeof Layout>) {
  return c.html(`<!DOCTYPE html>${node.toString()}`, status);
}

function cookieOptions(c: Context) {
  return {
    path: "/",
    httpOnly: true,
    sameSite: "Lax" as const,
    maxAge: 60 * 60 * 24 * 400,
    secure: new URL(c.req.url).protocol === "https:",
  };
}

function topicOf(c: Context) {
  const topic = c.req.query("topic") ?? "";
  return isTopic(topic) ? topic : null;
}

app.get("/", async (c) => {
  const today = manilaToday();
  const prefs = prefsOf(c, currentPath(c));
  const todays = await getDigestByDate(c.env.DB, today);
  const digest = todays ?? (await getLatestDigest(c.env.DB));
  const body = digest ? (
    <DigestBody
      date={digest.date}
      generatedAt={digest.generatedAt}
      note={digest.note}
      shortDay={digest.shortDay}
      alsoNotable={digest.alsoNotable}
      items={digest.items}
      topic={topicOf(c)}
      next={prefs.next}
      thumbs={prefs.thumbs}
      heading="Today"
      notice={
        digest.date === today
          ? undefined
          : `No digest for ${formatManilaDay(today)} yet. Showing ${formatManilaDay(digest.date)}.`
      }
    />
  ) : (
    <EmptyToday today={today} />
  );
  return page(c, 200, (
    <Layout {...prefs} title="Today · Morning reader" section="today">
      {body}
    </Layout>
  ));
});

app.get("/archive", async (c) => {
  const prefs = prefsOf(c, currentPath(c));
  const days = await listArchive(c.env.DB);
  return page(c, 200, (
    <Layout {...prefs} title="Archive · Morning reader" section="archive">
      <ArchiveList days={days} />
    </Layout>
  ));
});

app.get("/saved", async (c) => {
  const prefs = prefsOf(c, currentPath(c));
  const items = await listSaved(c.env.DB);
  return page(c, 200, (
    <Layout {...prefs} title="Saved · Morning reader" section="saved">
      <SavedList items={items} topic={topicOf(c)} next={prefs.next} thumbs={prefs.thumbs} />
    </Layout>
  ));
});

app.get("/d/:date", async (c) => {
  const date = c.req.param("date");
  const prefs = prefsOf(c, currentPath(c));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return page(c, 404, (
      <Layout {...prefs} title="Not found · Morning reader" section="">
        <Missing message="That date is not a digest." />
      </Layout>
    ));
  }
  const digest = await getDigestByDate(c.env.DB, date);
  if (!digest) {
    return page(c, 404, (
      <Layout {...prefs} title="Not found · Morning reader" section="">
        <Missing message="No digest for that day." />
      </Layout>
    ));
  }
  return page(c, 200, (
    <Layout {...prefs} title={`${formatManilaDay(date)} · Morning reader`} section="">
      <DigestBody
        date={digest.date}
        generatedAt={digest.generatedAt}
        note={digest.note}
        shortDay={digest.shortDay}
        alsoNotable={digest.alsoNotable}
        items={digest.items}
        topic={topicOf(c)}
        next={prefs.next}
        thumbs={prefs.thumbs}
        heading={formatManilaDay(date)}
      />
    </Layout>
  ));
});

async function readForm(c: Context<{ Bindings: Env }>, read: boolean) {
  const body = await c.req.parseBody();
  const url = typeof body.url === "string" ? body.url : "";
  const next = safeNext(typeof body.next === "string" ? body.next : undefined, "/");
  const ok = await setRead(c.env.DB, url, read);
  if (!ok) return c.text("Not found", 404);
  return c.redirect(next, 303);
}

async function saveForm(c: Context<{ Bindings: Env }>, saved: boolean) {
  const body = await c.req.parseBody();
  const url = typeof body.url === "string" ? body.url : "";
  const next = safeNext(typeof body.next === "string" ? body.next : undefined, "/");
  const ok = await setSaved(c.env.DB, url, saved);
  if (!ok) return c.text("Not found", 404);
  return c.redirect(next, 303);
}

app.post("/items/read", (c) => readForm(c, true));
app.post("/items/unread", (c) => readForm(c, false));
app.post("/items/save", (c) => saveForm(c, true));
app.post("/items/unsave", (c) => saveForm(c, false));

app.post("/prefs", async (c) => {
  const body = await c.req.parseBody();
  const next = safeNext(typeof body.next === "string" ? body.next : undefined, "/");
  const options = cookieOptions(c);
  const theme = typeof body.theme === "string" ? body.theme : "";
  const eink = typeof body.eink === "string" ? body.eink : "";
  const thumbs = typeof body.thumbs === "string" ? body.thumbs : "";
  if (theme === "light" || theme === "dark" || theme === "system") {
    setCookie(c, "theme", theme, options);
  }
  if (eink === "0" || eink === "1") setCookie(c, "eink", eink, options);
  if (thumbs === "0" || thumbs === "1") setCookie(c, "thumbs", thumbs, options);
  return c.redirect(next, 303);
});

export default app;
