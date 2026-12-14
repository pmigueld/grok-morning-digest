import type { Child } from "hono/jsx";
import type { ArchiveDay, ViewItem } from "./db";
import {
  CAVEAT_LABELS,
  TOPIC_LABELS,
  TOPICS_IN_ORDER,
  type Topic,
} from "./schema";
import { formatManilaDateTime, formatManilaDay } from "./time";

export type Appearance = "light" | "dark" | "system";

export type PagePrefs = {
  theme: Appearance;
  eink: boolean;
  thumbs: boolean;
  next: string;
};

function appearanceLabel(prefs: PagePrefs): string {
  if (prefs.eink) return "E-ink";
  if (prefs.theme === "dark") return "Dark";
  if (prefs.theme === "light") return "Light";
  return "System";
}

export function Layout(props: PagePrefs & { title: string; section: string; children: Child }) {
  const appearance = appearanceLabel(props);
  return (
    <html lang="en" data-theme={props.theme} data-eink={props.eink ? "1" : "0"}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <meta name="color-scheme" content={props.eink ? "light" : "light dark"} />
        <title>{props.title}</title>
        <link rel="stylesheet" href="/style.css" />
      </head>
      <body>
        <a class="skip" href="#content">
          Skip to content
        </a>
        <div class="sheet">
          <header>
            <p class="brand">Morning reader</p>
            <nav aria-label="Sections">
              <ul class="nav">
                <li>
                  <a href="/" aria-current={props.section === "today" ? "page" : undefined}>
                    Today
                  </a>
                </li>
                <li>
                  <a href="/archive" aria-current={props.section === "archive" ? "page" : undefined}>
                    Archive
                  </a>
                </li>
                <li>
                  <a href="/saved" aria-current={props.section === "saved" ? "page" : undefined}>
                    Saved
                  </a>
                </li>
              </ul>
            </nav>
            <p class="mode-now">Appearance: {appearance}</p>
            <form method="post" action="/prefs" class="modes">
              <input type="hidden" name="next" value={props.next} />
              <button type="submit" name="theme" value="light">
                Light
              </button>
              <button type="submit" name="theme" value="dark">
                Dark
              </button>
              <button type="submit" name="theme" value="system">
                System
              </button>
              {props.eink ? (
                <button type="submit" name="eink" value="0">
                  Leave e-ink
                </button>
              ) : (
                <button type="submit" name="eink" value="1">
                  E-ink
                </button>
              )}
              <button type="submit" name="thumbs" value={props.thumbs ? "0" : "1"}>
                {props.thumbs ? "Hide images" : "Show images"}
              </button>
            </form>
          </header>
          <main id="content">{props.children}</main>
          <footer>
            <p>Private morning reader. Dates are Asia/Manila.</p>
          </footer>
        </div>
      </body>
    </html>
  );
}

export function TopicNav(props: { base: string; topic: Topic | null }) {
  const href = (topic: Topic | null) => (topic ? `${props.base}?topic=${topic}` : props.base);
  return (
    <nav aria-label="Topics">
      <ul class="topics">
        <li>
          <a href={href(null)} aria-current={props.topic === null ? "page" : undefined}>
            All{props.topic === null ? " selected" : ""}
          </a>
        </li>
        {TOPICS_IN_ORDER.map((topic) => (
          <li key={topic}>
            <a href={href(topic)} aria-current={props.topic === topic ? "page" : undefined}>
              {TOPIC_LABELS[topic]}
              {props.topic === topic ? " selected" : ""}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function counts(item: ViewItem): string | null {
  const engagement = item.engagement;
  if (!engagement) return null;
  const parts: string[] = [];
  if (engagement.likes !== undefined) parts.push(`${engagement.likes} likes`);
  if (engagement.reposts !== undefined) parts.push(`${engagement.reposts} reposts`);
  if (engagement.replies !== undefined) parts.push(`${engagement.replies} replies`);
  if (engagement.views !== undefined) parts.push(`${engagement.views} views`);
  return parts.length ? parts.join(", ") : null;
}

export function ItemCard(props: { item: ViewItem; next: string; thumbs: boolean; date?: string }) {
  const { item } = props;
  const thumb =
    props.thumbs && item.thumbnailUrl?.startsWith("https://") ? item.thumbnailUrl : null;
  const engagement = counts(item);
  return (
    <article data-url={item.url}>
      <p class="kicker">Why it matters</p>
      <p class="why">{item.whyItMatters}</p>
      <h2>{item.title}</h2>
      <p class="summary">{item.summary}</p>
      <p class="meta">
        <a href={`https://x.com/${item.author}`}>@{item.author}</a>
        {" · "}
        <a href={`?topic=${item.topic}`}>{TOPIC_LABELS[item.topic]}</a>
        {" · "}
        <a href={item.url}>Open post</a>
        {props.date ? ` · ${formatManilaDay(props.date)}` : null}
      </p>
      {engagement ? <p class="meta">{engagement}</p> : null}
      {item.caveats.length || item.caveatNote ? (
        <div>
          {item.caveats.length ? (
            <ul class="badges">
              {item.caveats.map((caveat) => (
                <li key={caveat}>{CAVEAT_LABELS[caveat]}</li>
              ))}
            </ul>
          ) : null}
          {item.caveatNote ? <p class="meta">{item.caveatNote}</p> : null}
        </div>
      ) : null}
      {thumb ? <img class="thumb" src={thumb} alt="" /> : null}
      <p class="state">
        <span class="read-state">{item.read ? "Read" : "Unread"}</span>
        {" · "}
        <span class="save-state">{item.saved ? "Saved" : "Not saved"}</span>
      </p>
      <div class="actions">
        <form method="post" action={item.read ? "/items/unread" : "/items/read"}>
          <input type="hidden" name="url" value={item.url} />
          <input type="hidden" name="next" value={props.next} />
          <button type="submit">{item.read ? "Mark unread" : "Mark read"}</button>
        </form>
        <form method="post" action={item.saved ? "/items/unsave" : "/items/save"}>
          <input type="hidden" name="url" value={item.url} />
          <input type="hidden" name="next" value={props.next} />
          <button type="submit">{item.saved ? "Unsave" : "Save"}</button>
        </form>
      </div>
    </article>
  );
}

export function DigestBody(props: {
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
}) {
  const visible = props.topic ? props.items.filter((item) => item.topic === props.topic) : props.items;
  return (
    <>
      <h1>{props.heading}</h1>
      <p class="lead">
        <time datetime={props.date}>{formatManilaDay(props.date)}</time>
        {props.shortDay ? " · Short day" : null}
      </p>
      {props.generatedAt ? (
        <p class="meta">Assembled {formatManilaDateTime(props.generatedAt)} Manila</p>
      ) : null}
      {props.notice ? <p class="notice">{props.notice}</p> : null}
      {props.note ? <p class="note">{props.note}</p> : null}
      <TopicNav base={props.next.split("?")[0]!} topic={props.topic} />
      {visible.length === 0 ? (
        <p class="empty">No posts in this topic.</p>
      ) : (
        visible.map((item) => (
          <ItemCard key={item.url} item={item} next={props.next} thumbs={props.thumbs} />
        ))
      )}
      {props.alsoNotable.length ? (
        <section class="also">
          <h2>Also notable</h2>
          <ul>
            {props.alsoNotable.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export function ArchiveList(props: { days: ArchiveDay[] }) {
  return (
    <>
      <h1>Archive</h1>
      <p class="lead">Every digest, newest first.</p>
      {props.days.length === 0 ? (
        <p class="empty">No digests yet.</p>
      ) : (
        <ul class="days">
          {props.days.map((day) => (
            <li key={day.date}>
              <a href={`/d/${day.date}`}>
                <time datetime={day.date}>{formatManilaDay(day.date)}</time>
              </a>
              <span>
                {day.itemCount} {day.itemCount === 1 ? "post" : "posts"}
              </span>
              {day.shortDay ? <span>Short day</span> : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function SavedList(props: {
  items: Array<ViewItem & { date: string }>;
  topic: Topic | null;
  next: string;
  thumbs: boolean;
}) {
  const visible = props.topic ? props.items.filter((item) => item.topic === props.topic) : props.items;
  return (
    <>
      <h1>Saved</h1>
      <p class="lead">Posts you kept.</p>
      <TopicNav base="/saved" topic={props.topic} />
      {props.items.length === 0 ? (
        <p class="empty">Nothing saved yet.</p>
      ) : visible.length === 0 ? (
        <p class="empty">No saved posts in this topic.</p>
      ) : (
        visible.map((item) => (
          <ItemCard key={item.url} item={item} next={props.next} thumbs={props.thumbs} date={item.date} />
        ))
      )}
    </>
  );
}

export function EmptyToday(props: { today: string }) {
  return (
    <>
      <h1>Today</h1>
      <p class="lead">
        <time datetime={props.today}>{formatManilaDay(props.today)}</time>
      </p>
      <p class="empty">Nothing posted yet. The morning digest usually lands around 8:00 Manila.</p>
      <p>
        <a href="/archive">Browse the archive</a>
      </p>
    </>
  );
}

export function Missing(props: { message: string }) {
  return (
    <>
      <h1>Not found</h1>
      <p class="empty">{props.message}</p>
      <p>
        <a href="/">Back to today</a>
      </p>
    </>
  );
}
