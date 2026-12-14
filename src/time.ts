const MANILA = "Asia/Manila";

export function manilaToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: MANILA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function formatManilaDay(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const noonManila = new Date(Date.UTC(year!, month! - 1, day!, 4, 0, 0));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: MANILA,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(noonManila);
}

export function formatManilaDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: MANILA,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}
