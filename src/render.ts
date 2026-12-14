import {
  CAVEAT_LABELS,
  TOPICS_IN_ORDER,
  TOPIC_LABELS,
  type Topic,
} from "./constants";
import type { ArchiveDay, ViewItem } from "./db";
import { formatManilaDateTime, formatManilaDay } from "./time";
import { CLIENT_SCRIPT } from "./client";
import rawCss from "./style.css";

export type Appearance = "light" | "dark" | "system";

export type PagePrefs = {
  theme: Appearance;
  eink: boolean;
  thumbs: boolean;
  next: string;
};

function minifyCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{};:,>~])\s*/g, "$1")
    .replace(/;}/g, "}")
    .trim();
}

export const MINIFIED_CSS = minifyCss(rawCss);

const ESC_RE = /[&<>"']/;
const ESC_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function esc(value: string): string {
  if (!ESC_RE.test(value)) return value;
  return value.replace(/[&<>"']/g, (ch) => ESC_MAP[ch]!);
}

function appearanceLabel(prefs: PagePrefs): string {
  if (prefs.eink) return "E-ink";
  if (prefs.theme === "dark") return "Dark";
  if (prefs.theme === "light") return "Light";
  return "System";
}

function formatNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

function formatCounts(item: ViewItem): string | null {
  const e = item.engagement;
  if (!e) return null;
  const parts: string[] = [];
  if (e.likes !== undefined) parts.push(`${formatNum(e.likes)} likes`);
  if (e.reposts !== undefined) parts.push(`${formatNum(e.reposts)} reposts`);
  if (e.replies !== undefined) parts.push(`${formatNum(e.replies)} replies`);
  if (e.views !== undefined) parts.push(`${formatNum(e.views)} views`);
  return parts.length ? parts.join(" · ") : null;
}

const BRAND_MARK =
  '<svg class="brand-mark" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">' +
  '<path d="M2 13.5h14M4.5 10.5a4.5 4.5 0 0 1 9 0M9 2.5v2.2M3.6 5.6l1.5 1.5M14.4 5.6l-1.5 1.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
  "</svg>";

const FAVICON_HREF =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 18 18' fill='none'%3E%3Cpath d='M2 13.5h14M4.5 10.5a4.5 4.5 0 0 1 9 0M9 2.5v2.2M3.6 5.6l1.5 1.5M14.4 5.6l-1.5 1.5' stroke='%231b4d3e' stroke-width='1.7' stroke-linecap='round'/%3E%3C/svg%3E";

export function renderLayout(
  prefs: PagePrefs,
  title: string,
  section: string,
  content: string,
): string {
  const appearance = appearanceLabel(prefs);
  const nextEsc = esc(prefs.next);
  const einkStr = prefs.eink ? "1" : "0";
  const colorScheme = prefs.eink ? "light" : "light dark";

  const navLink = (href: string, id: string, label: string) =>
    `<li><a href="${href}"${section === id ? ' aria-current="page"' : ""}>${label}</a></li>`;

  const themeBtn = (val: Appearance, label: string) =>
    `<button type="submit" name="theme" value="${val}" aria-pressed="${!prefs.eink && prefs.theme === val ? "true" : "false"}">${label}</button>`;

  return (
    `<!DOCTYPE html><html lang="en" data-theme="${prefs.theme}" data-eink="${einkStr}">` +
    `<head>` +
    `<meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="robots" content="noindex">` +
    `<meta name="color-scheme" content="${colorScheme}">` +
    `<link rel="icon" href="${FAVICON_HREF}">` +
    `<title>${esc(title)}</title>` +
    `<style>${MINIFIED_CSS}</style>` +
    `</head>` +
    `<body data-section="${esc(section)}">` +
    `<a class="skip" href="#content">Skip to content</a>` +
    `<div class="sheet">` +
    `<header class="masthead">` +
    `<div class="mast-row">` +
    `<a class="brand" href="/">${BRAND_MARK}<span>Morning reader</span></a>` +
    `<nav aria-label="Sections"><ul class="nav">` +
    navLink("/", "today", "Today") +
    navLink("/archive", "archive", "Archive") +
    navLink("/saved", "saved", "Saved") +
    `</ul></nav>` +
    `</div>` +
    `<div class="utility-bar">` +
    `<p class="mode-now">Appearance: <span data-mode-label>${appearance}</span></p>` +
    `<form method="post" action="/prefs" class="modes">` +
    `<input type="hidden" name="next" value="${nextEsc}">` +
    `<div class="seg" role="group" aria-label="Theme">` +
    themeBtn("light", "Light") +
    themeBtn("dark", "Dark") +
    themeBtn("system", "System") +
    `</div>` +
    `<button type="submit" class="util-btn" name="eink" value="${prefs.eink ? "0" : "1"}" aria-pressed="${prefs.eink ? "true" : "false"}">${prefs.eink ? "Leave e-ink" : "E-ink"}</button>` +
    `<button type="submit" class="util-btn" name="thumbs" value="${prefs.thumbs ? "0" : "1"}" aria-pressed="${prefs.thumbs ? "true" : "false"}">${prefs.thumbs ? "Hide images" : "Show images"}</button>` +
    `</form>` +
    `</div>` +
    `</header>` +
    `<main id="content">${content}</main>` +
    `<footer>` +
    `<p>Private morning reader · Asia/Manila</p>` +
    `<p class="kbd-hint" aria-hidden="true">j/k move · r read · s save · o open</p>` +
    `</footer>` +
    `</div>` +
    `<script>${CLIENT_SCRIPT}</script>` +
    `</body></html>`
  );
}

function renderTopicNav(base: string, active: Topic | null, items: ViewItem[]): string {
  const counts: Record<string, number> = {};
  for (let i = 0; i < items.length; i++) {
    const t = items[i]!.topic;
    counts[t] = (counts[t] ?? 0) + 1;
  }

  let html = `<nav class="topic-bar" aria-label="Topics"><ul class="topics">`;
  const allCur = active === null;
  html +=
    `<li><a href="${esc(base)}"${allCur ? ' aria-current="page"' : ""}>` +
    `All` +
    (items.length ? `<span class="topic-count" aria-hidden="true">${items.length}</span>` : "") +
    (allCur ? `<span class="sr-only"> selected</span>` : "") +
    `</a></li>`;

  for (let i = 0; i < TOPICS_IN_ORDER.length; i++) {
    const topic = TOPICS_IN_ORDER[i]!;
    const count = counts[topic] ?? 0;
    const isCur = active === topic;
    html +=
      `<li><a href="${esc(base)}?topic=${topic}"${isCur ? ' aria-current="page"' : ""}${count === 0 ? ' data-empty="1"' : ""}>` +
      TOPIC_LABELS[topic] +
      (count > 0 ? `<span class="topic-count" aria-hidden="true">${count}</span>` : "") +
      (isCur ? `<span class="sr-only"> selected</span>` : "") +
      `</a></li>`;
  }
  html += `</ul></nav>`;
  return html;
}

function renderItemCard(
  item: ViewItem,
  index: number,
  base: string,
  next: string,
  thumbs: boolean,
  date?: string,
): string {
  const num = index < 9 ? `0${index + 1}` : String(index + 1);
  const urlEsc = esc(item.url);
  const nextEsc = esc(next);
  const authorEsc = esc(item.author);
  const validThumb = item.thumbnailUrl?.startsWith("https://") ? item.thumbnailUrl : null;
  const engagement = formatCounts(item);

  let caveatsHtml = "";
  if (item.caveats.length || item.caveatNote) {
    caveatsHtml += `<div class="caveats">`;
    if (item.caveats.length) {
      caveatsHtml += `<ul class="badges">`;
      for (let i = 0; i < item.caveats.length; i++) {
        caveatsHtml += `<li>${CAVEAT_LABELS[item.caveats[i]!]}</li>`;
      }
      caveatsHtml += `</ul>`;
    }
    if (item.caveatNote) {
      caveatsHtml += `<p class="caveat-note">${esc(item.caveatNote)}</p>`;
    }
    caveatsHtml += `</div>`;
  }

  let thumbHtml = "";
  if (validThumb) {
    const thumbEsc = esc(validThumb);
    thumbHtml = thumbs
      ? `<div class="thumb-slot" data-thumb="${thumbEsc}"><img class="thumb" src="${thumbEsc}" alt="" loading="lazy" decoding="async"></div>`
      : `<div class="thumb-slot" data-thumb="${thumbEsc}"></div>`;
  }

  return (
    `<article class="card" data-url="${urlEsc}" data-topic="${item.topic}" data-read="${item.read ? "1" : "0"}" data-saved="${item.saved ? "1" : "0"}">` +
    `<div class="card-top">` +
    `<div class="card-id">` +
    `<span class="card-num">${num}</span>` +
    `<a class="topic-tag" href="${esc(base)}?topic=${item.topic}">${TOPIC_LABELS[item.topic]}</a>` +
    `</div>` +
    `<p class="state"><span class="read-state">${item.read ? "Read" : "Unread"}</span><span aria-hidden="true">·</span><span class="save-state">${item.saved ? "Saved" : "Not saved"}</span></p>` +
    `</div>` +
    `<div class="why-box">` +
    `<p class="kicker">Why it matters</p>` +
    `<p class="why">${esc(item.whyItMatters)}</p>` +
    `</div>` +
    `<h2 class="card-title"><a href="${urlEsc}" target="_blank" rel="noopener noreferrer">${esc(item.title)}</a></h2>` +
    `<p class="summary">${esc(item.summary)}</p>` +
    caveatsHtml +
    thumbHtml +
    `<div class="card-foot">` +
    `<div class="meta-stack">` +
    `<p class="meta">` +
    `<a href="https://x.com/${authorEsc}" target="_blank" rel="noopener noreferrer">@${authorEsc}</a>` +
    `<span aria-hidden="true">·</span>` +
    `<a class="ext-link" href="${urlEsc}" target="_blank" rel="noopener noreferrer">Open post ↗</a>` +
    (date ? `<span aria-hidden="true">·</span><span>${esc(formatManilaDay(date))}</span>` : "") +
    `</p>` +
    (engagement ? `<p class="engagement">${esc(engagement)}</p>` : "") +
    `</div>` +
    `<div class="actions">` +
    `<form method="post" action="${item.read ? "/items/unread" : "/items/read"}" data-kind="read">` +
    `<input type="hidden" name="url" value="${urlEsc}">` +
    `<input type="hidden" name="next" value="${nextEsc}">` +
    `<button type="submit" class="act-btn act-read">${item.read ? "Mark unread" : "Mark read"}</button>` +
    `</form>` +
    `<form method="post" action="${item.saved ? "/items/unsave" : "/items/save"}" data-kind="save">` +
    `<input type="hidden" name="url" value="${urlEsc}">` +
    `<input type="hidden" name="next" value="${nextEsc}">` +
    `<button type="submit" class="act-btn act-save">${item.saved ? "Unsave" : "Save"}</button>` +
    `</form>` +
    `</div>` +
    `</div>` +
    `</article>`
  );
}

export function renderDigestBody(props: {
  date: string;
  generatedAt: string | null;
  note: string | null;
  shortDay: boolean;
  alsoNotable: string[];
  items: ViewItem[];
  topic: Topic | null;
  next: string;
  thumbs: boolean;
  heading: string;
  notice?: string;
}): string {
  const base = props.next.split("?")[0] || "/";
  const visible = props.topic
    ? props.items.filter((item) => item.topic === props.topic)
    : props.items;
  let readCount = 0;
  for (let i = 0; i < props.items.length; i++) {
    if (props.items[i]!.read) readCount++;
  }
  const totalCount = props.items.length;
  const pct = totalCount ? Math.round((readCount / totalCount) * 100) : 0;
  const progressLabel =
    totalCount > 0 && readCount === totalCount
      ? `All ${totalCount} read`
      : `${readCount} of ${totalCount} read`;

  let html =
    `<section class="edition-head">` +
    `<p class="edition-eyebrow"><time datetime="${esc(props.date)}">${esc(formatManilaDay(props.date))}</time>` +
    (props.shortDay ? `<span class="short-pill">Short day</span>` : "") +
    `</p>` +
    `<div class="title-row">` +
    `<h1>${esc(props.heading)}</h1>` +
    `<div class="progress" aria-label="Reading progress">` +
    `<span data-progress-text>${progressLabel}</span>` +
    `<span class="progress-track" aria-hidden="true"><span class="progress-fill" data-progress-fill style="width:${pct}%"></span></span>` +
    `</div>` +
    `</div>` +
    (props.generatedAt
      ? `<p class="assembled">Assembled ${esc(formatManilaDateTime(props.generatedAt))} Manila</p>`
      : "") +
    (props.notice ? `<p class="notice">${esc(props.notice)}</p>` : "") +
    (props.note ? `<p class="note">${esc(props.note)}</p>` : "") +
    `</section>`;

  html += renderTopicNav(base, props.topic, props.items);

  html += `<div class="feed"${props.topic === null ? ' data-all="1"' : ""}>`;
  if (visible.length === 0) {
    html += `<p class="empty" data-empty-topic>No posts in this topic.</p>`;
  } else {
    for (let i = 0; i < visible.length; i++) {
      html += renderItemCard(visible[i]!, i, base, props.next, props.thumbs);
    }
    if (props.topic === null) {
      html += `<p class="empty" data-empty-topic hidden>No posts in this topic.</p>`;
    }
  }
  html += `</div>`;

  if (props.alsoNotable.length) {
    html += `<section class="also"><h2>Also notable</h2><ul>`;
    for (let i = 0; i < props.alsoNotable.length; i++) {
      html += `<li>${esc(props.alsoNotable[i]!)}</li>`;
    }
    html += `</ul></section>`;
  }

  return html;
}

export function renderArchiveList(days: ArchiveDay[]): string {
  let html =
    `<section class="edition-head">` +
    `<p class="edition-eyebrow">Edition index</p>` +
    `<h1>Archive</h1>` +
    `<p class="lead">Every digest, newest first.</p>` +
    `</section>`;

  if (days.length === 0) {
    html += `<p class="empty">No digests yet.</p>`;
  } else {
    html += `<ul class="days">`;
    for (let i = 0; i < days.length; i++) {
      const day = days[i]!;
      const countText = `${day.itemCount} ${day.itemCount === 1 ? "post" : "posts"}`;
      html +=
        `<li><a class="day-row" href="/d/${esc(day.date)}">` +
        `<span class="day-date"><time datetime="${esc(day.date)}">${esc(formatManilaDay(day.date))}</time></span>` +
        `<span class="day-meta">` +
        (day.shortDay ? `<span class="short-pill">Short day</span>` : "") +
        `<span>${countText}</span>` +
        `<span class="day-arrow" aria-hidden="true">→</span>` +
        `</span>` +
        `</a></li>`;
    }
    html += `</ul>`;
  }
  return html;
}

export function renderSavedList(props: {
  items: Array<ViewItem & { date: string }>;
  topic: Topic | null;
  next: string;
  thumbs: boolean;
}): string {
  const visible = props.topic
    ? props.items.filter((item) => item.topic === props.topic)
    : props.items;

  let html =
    `<section class="edition-head">` +
    `<p class="edition-eyebrow">Reading shelf</p>` +
    `<h1>Saved</h1>` +
    `<p class="lead">Posts you kept.</p>` +
    `</section>`;

  html += renderTopicNav("/saved", props.topic, props.items);

  html += `<div class="feed"${props.topic === null ? ' data-all="1"' : ""}>`;
  if (props.items.length === 0) {
    html += `<p class="empty" data-empty-saved>Nothing saved yet.</p>`;
  } else if (visible.length === 0) {
    html += `<p class="empty" data-empty-topic>No saved posts in this topic.</p>`;
  } else {
    for (let i = 0; i < visible.length; i++) {
      const item = visible[i]!;
      html += renderItemCard(item, i, "/saved", props.next, props.thumbs, item.date);
    }
    html += `<p class="empty" data-empty-topic hidden>No saved posts in this topic.</p>`;
    html += `<p class="empty" data-empty-saved hidden>Nothing saved yet.</p>`;
  }
  html += `</div>`;
  return html;
}

export function renderEmptyToday(today: string): string {
  return (
    `<section class="edition-head">` +
    `<p class="edition-eyebrow"><time datetime="${esc(today)}">${esc(formatManilaDay(today))}</time></p>` +
    `<h1>Today</h1>` +
    `</section>` +
    `<div class="empty">` +
    `<p style="margin:0 0 0.65rem">Nothing posted yet. The morning digest usually lands around 8:00 Manila.</p>` +
    `<p style="margin:0"><a href="/archive">Browse the archive →</a></p>` +
    `</div>`
  );
}

export function renderMissing(message: string): string {
  return (
    `<section class="edition-head">` +
    `<p class="edition-eyebrow">404</p>` +
    `<h1>Not found</h1>` +
    `</section>` +
    `<div class="empty">` +
    `<p style="margin:0 0 0.65rem">${esc(message)}</p>` +
    `<p style="margin:0"><a href="/">Back to today →</a></p>` +
    `</div>`
  );
}
