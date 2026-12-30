// Calendar days -> the bounds a date range filter sends (ADR 0002 D-1, D-5). No dependencies:
// the offsets of a time zone come from `Intl`.
import { remember } from "./small-cache.ts";

const DAY = 86_400_000;

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** UTC time value of 00:00 of a valid `YYYY-MM-DD` day. */
function utcMidnight(day: string): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d); // not Date.UTC: it moves the years 0-99 into 19xx
  return t.getTime();
}

/** The day after a valid `YYYY-MM-DD` day; undefined after 9999-12-31. */
export function nextDay(day: string): string | undefined {
  const t = new Date(utcMidnight(day) + DAY);
  const y = t.getUTCFullYear();
  return y > 9999 ? undefined : `${pad(y, 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

const formats = new Map<string, Intl.DateTimeFormat>();

/** Offset of `timeZone` from UTC at the instant `t`, in whole minutes. */
function offsetMinutes(t: number, timeZone: string): number {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      era: "short",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    remember(formats, timeZone, format);
  }
  const parts: Record<string, string> = {};
  for (const p of format.formatToParts(t)) parts[p.type] = p.value;
  const year = Number(parts["year"]);
  const wall = new Date(0);
  wall.setUTCFullYear(
    parts["era"] === "BC" ? 1 - year : year,
    Number(parts["month"]) - 1,
    Number(parts["day"]),
  );
  wall.setUTCHours(Number(parts["hour"]), Number(parts["minute"]), Number(parts["second"]), 0);
  // Rounded: before standard time some zones were off by seconds, which ISO 8601 cannot say.
  return Math.round((wall.getTime() - t) / 60_000);
}

/**
 * The first instant of a valid `YYYY-MM-DD` day in `timeZone`, as ISO 8601 with its offset.
 * Where a clock change skips midnight that is the instant of the change; where midnight happens
 * twice it is the first of the two.
 */
export function startOfDay(day: string, timeZone: string): string {
  const midnight = utcMidnight(day);
  const before = offsetMinutes(midnight - DAY, timeZone);
  const after = offsetMinutes(midnight + DAY, timeZone);
  const exact = [before, after]
    .map((offset) => ({ offset, t: midnight - offset * 60_000 }))
    .filter((c) => offsetMinutes(c.t, timeZone) === c.offset)
    .map((c) => c.t);
  const t = exact.length > 0 ? Math.min(...exact) : midnight - before * 60_000;
  const offset = offsetMinutes(t, timeZone);
  const wall = new Date(t + offset * 60_000).toISOString().slice(0, 19);
  const abs = Math.abs(offset);
  return `${wall}${offset < 0 ? "-" : "+"}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}
