const MANILA = "Asia/Manila";
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

const DAY_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA,
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});

const DATETIME_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: MANILA,
  dateStyle: "medium",
  timeStyle: "short",
});

const dayCache = new Map<string, string>();
const dateTimeCache = new Map<string, string>();

export function manilaToday(now = new Date()): string {
  // Asia/Manila is permanently UTC+8 with no DST.
  return new Date(now.getTime() + MANILA_OFFSET_MS).toISOString().slice(0, 10);
}

export function formatManilaDay(isoDate: string): string {
  const cached = dayCache.get(isoDate);
  if (cached !== undefined) return cached;
  const parts = isoDate.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const noonManila = new Date(Date.UTC(year, month - 1, day, 4, 0, 0));
  const formatted = DAY_FMT.format(noonManila);
  if (dayCache.size >= 512) dayCache.clear();
  dayCache.set(isoDate, formatted);
  return formatted;
}

export function formatManilaDateTime(iso: string): string {
  const cached = dateTimeCache.get(iso);
  if (cached !== undefined) return cached;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const formatted = DATETIME_FMT.format(date);
  if (dateTimeCache.size >= 256) dateTimeCache.clear();
  dateTimeCache.set(iso, formatted);
  return formatted;
}
