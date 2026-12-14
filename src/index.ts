import { ingestAuthorized, requireUiAccess } from "./auth";
import { isTopic } from "./constants";
import {
  getDigestByDate,
  getTodayOrLatestDigest,
  listArchive,
  listSaved,
  setRead,
  setSaved,
  upsertDigest,
} from "./db";
import type { Env } from "./env";
import {
  MINIFIED_CSS,
  renderArchiveList,
  renderDigestBody,
  renderEmptyToday,
  renderLayout,
  renderMissing,
  renderSavedList,
  type Appearance,
  type PagePrefs,
} from "./render";
import { formatManilaDay, manilaToday } from "./time";
import { validateDigest } from "./validate";

const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
};

function withSecurity(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  headers.set("x-frame-options", "DENY");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...SECURITY_HEADERS,
    },
  });
}

// Fast FNV-1a 32-bit hash for weak ETag generation (zero crypto overhead).
function weakEtag(body: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < body.length; i++) {
    hash ^= body.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `W/"${(hash >>> 0).toString(36)}-${body.length.toString(36)}"`;
}

const CSS_ETAG = weakEtag(MINIFIED_CSS);

function htmlResponse(request: Request, status: 200 | 404, html: string): Response {
  const etag = weakEtag(html);
  if (status === 200 && request.headers.get("if-none-match") === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        "cache-control": "private, no-cache",
        vary: "Cookie",
        ...SECURITY_HEADERS,
      },
    });
  }
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-cache",
      etag,
      vary: "Cookie",
      ...SECURITY_HEADERS,
    },
  });
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  const parts = header.split(";");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function prefsOf(request: Request, next: string): PagePrefs {
  const cookies = parseCookies(request.headers.get("cookie"));
  const rawTheme = cookies.theme;
  const theme: Appearance =
    rawTheme === "light" || rawTheme === "dark" || rawTheme === "system" ? rawTheme : "system";
  return {
    theme,
    eink: cookies.eink === "1",
    thumbs: cookies.thumbs === "1",
    next,
  };
}

function safeNext(value: string | null, fallback: string): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }
  if (!/^\/[A-Za-z0-9\-._~/?=&%]*$/.test(value)) return fallback;
  return value;
}

function buildCookie(name: string, value: string, secure: boolean): string {
  return `${name}=${value}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

function wantsJson(request: Request): boolean {
  const accept = request.headers.get("accept");
  return accept !== null && accept.includes("application/json");
}

const FORM_DECODER = new TextDecoder();

async function readFormParams(request: Request): Promise<URLSearchParams> {
  const ct = request.headers.get("content-type") ?? "";
  if (ct.includes("application/x-www-form-urlencoded")) {
    return new URLSearchParams(FORM_DECODER.decode(await request.arrayBuffer()));
  }
  const fd = await request.formData();
  const params = new URLSearchParams();
  for (const [k, v] of fd.entries()) {
    if (typeof v === "string") params.set(k, v);
  }
  return params;
}

function redirect303(location: string, extraCookies?: string[]): Response {
  const headers = new Headers({
    location,
    ...SECURITY_HEADERS,
  });
  if (extraCookies) {
    for (const cookie of extraCookies) headers.append("set-cookie", cookie);
  }
  return new Response(null, { status: 303, headers });
}

async function handleFetch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // Public API routes (bypass Cloudflare Access UI JWT check)
  if (path === "/api/health" && method === "GET") {
    return jsonResponse({ ok: true });
  }

  if (path === "/api/digests" && method === "POST") {
    const allowed = await ingestAuthorized(request.headers.get("authorization"), env.INGEST_TOKEN);
    if (!allowed) return jsonResponse({ error: "unauthorized" }, 401);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse(
        {
          error: "invalid_digest",
          issues: [{ code: "custom", message: "Request body must be JSON", path: [] }],
        },
        400,
      );
    }

    const parsed = validateDigest(body);
    if (!parsed.success) {
      return jsonResponse({ error: "invalid_digest", issues: parsed.issues }, 400);
    }

    const stored = await upsertDigest(env.DB, parsed.data);
    return jsonResponse(
      { id: stored.id, item_count: stored.itemCount },
      stored.created ? 201 : 200,
    );
  }

  // All non-API routes require Cloudflare Access JWT (unless DEV_BYPASS_AUTH=1)
  const denied = await requireUiAccess(request, env);
  if (denied) return withSecurity(denied);

  // Optional direct stylesheet route (HTML already inlines CSS for 0 extra RTTs)
  if (path === "/style.css" && method === "GET") {
    if (request.headers.get("if-none-match") === CSS_ETAG) {
      return new Response(null, {
        status: 304,
        headers: {
          etag: CSS_ETAG,
          "cache-control": "public, max-age=31536000, immutable",
          ...SECURITY_HEADERS,
        },
      });
    }
    return new Response(MINIFIED_CSS, {
      status: 200,
      headers: {
        "content-type": "text/css; charset=utf-8",
        "cache-control": "public, max-age=31536000, immutable",
        etag: CSS_ETAG,
        ...SECURITY_HEADERS,
      },
    });
  }

  const nextPath = path + url.search;
  const rawTopic = url.searchParams.get("topic") ?? "";
  const topic = isTopic(rawTopic) ? rawTopic : null;

  if (method === "GET") {
    if (path === "/") {
      const today = manilaToday();
      const prefs = prefsOf(request, nextPath);
      const digest = await getTodayOrLatestDigest(env.DB, today);
      const body = digest
        ? renderDigestBody({
            date: digest.date,
            generatedAt: digest.generatedAt,
            note: digest.note,
            shortDay: digest.shortDay,
            alsoNotable: digest.alsoNotable,
            items: digest.items,
            topic,
            next: prefs.next,
            thumbs: prefs.thumbs,
            heading: "Today",
            notice:
              digest.date === today
                ? undefined
                : `No digest for ${formatManilaDay(today)} yet. Showing ${formatManilaDay(digest.date)}.`,
          })
        : renderEmptyToday(today);
      return htmlResponse(request, 200, renderLayout(prefs, "Today · Morning reader", "today", body));
    }

    if (path === "/archive") {
      const prefs = prefsOf(request, nextPath);
      const days = await listArchive(env.DB);
      return htmlResponse(
        request,
        200,
        renderLayout(prefs, "Archive · Morning reader", "archive", renderArchiveList(days)),
      );
    }

    if (path === "/saved") {
      const prefs = prefsOf(request, nextPath);
      const items = await listSaved(env.DB);
      return htmlResponse(
        request,
        200,
        renderLayout(
          prefs,
          "Saved · Morning reader",
          "saved",
          renderSavedList({ items, topic, next: prefs.next, thumbs: prefs.thumbs }),
        ),
      );
    }

    if (path.startsWith("/d/")) {
      const date = path.slice(3);
      const prefs = prefsOf(request, nextPath);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return htmlResponse(
          request,
          404,
          renderLayout(
            prefs,
            "Not found · Morning reader",
            "",
            renderMissing("That date is not a digest."),
          ),
        );
      }
      const digest = await getDigestByDate(env.DB, date);
      if (!digest) {
        return htmlResponse(
          request,
          404,
          renderLayout(
            prefs,
            "Not found · Morning reader",
            "",
            renderMissing("No digest for that day."),
          ),
        );
      }
      return htmlResponse(
        request,
        200,
        renderLayout(
          prefs,
          `${formatManilaDay(date)} · Morning reader`,
          "",
          renderDigestBody({
            date: digest.date,
            generatedAt: digest.generatedAt,
            note: digest.note,
            shortDay: digest.shortDay,
            alsoNotable: digest.alsoNotable,
            items: digest.items,
            topic,
            next: prefs.next,
            thumbs: prefs.thumbs,
            heading: formatManilaDay(date),
          }),
        ),
      );
    }

    const prefs = prefsOf(request, "/");
    return htmlResponse(
      request,
      404,
      renderLayout(prefs, "Not found · Morning reader", "", renderMissing("Page not found.")),
    );
  }

  if (method === "POST") {
    if (path === "/items/read" || path === "/items/unread") {
      const params = await readFormParams(request);
      const itemUrl = params.get("url") ?? "";
      const next = safeNext(params.get("next"), "/");
      const result = await setRead(env.DB, itemUrl, path === "/items/read");
      if (!result.ok) {
        return wantsJson(request)
          ? jsonResponse({ ok: false, error: "not_found" }, 404)
          : withSecurity(new Response("Not found", { status: 404 }));
      }
      return wantsJson(request) ? jsonResponse(result, 200) : redirect303(next);
    }

    if (path === "/items/save" || path === "/items/unsave") {
      const params = await readFormParams(request);
      const itemUrl = params.get("url") ?? "";
      const next = safeNext(params.get("next"), "/");
      const result = await setSaved(env.DB, itemUrl, path === "/items/save");
      if (!result.ok) {
        return wantsJson(request)
          ? jsonResponse({ ok: false, error: "not_found" }, 404)
          : withSecurity(new Response("Not found", { status: 404 }));
      }
      return wantsJson(request) ? jsonResponse(result, 200) : redirect303(next);
    }

    if (path === "/prefs") {
      const params = await readFormParams(request);
      const next = safeNext(params.get("next"), "/");
      const secure = url.protocol === "https:";
      const cookies: string[] = [];
      const theme = params.get("theme");
      const eink = params.get("eink");
      const thumbs = params.get("thumbs");

      if (theme === "light" || theme === "dark" || theme === "system") {
        cookies.push(buildCookie("theme", theme, secure));
        // Choosing Light/Dark/System directly also exits e-ink unless eink=1 was explicitly sent.
        if (eink !== "1") cookies.push(buildCookie("eink", "0", secure));
      }
      if (eink === "0" || eink === "1") {
        cookies.push(buildCookie("eink", eink, secure));
      }
      if (thumbs === "0" || thumbs === "1") {
        cookies.push(buildCookie("thumbs", thumbs, secure));
      }

      if (wantsJson(request)) {
        const headers = new Headers(SECURITY_HEADERS);
        for (const cookie of cookies) headers.append("set-cookie", cookie);
        return new Response(null, { status: 204, headers });
      }
      return redirect303(next, cookies);
    }
  }

  return withSecurity(new Response("Not found", { status: 404 }));
}

const app = {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleFetch(request, env);
  },
  request(input: RequestInfo | URL, init: RequestInit | undefined, env: Env): Promise<Response> {
    return handleFetch(new Request(input, init), env);
  },
};

export default app;
