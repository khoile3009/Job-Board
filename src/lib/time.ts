// "Today" for daily goals, in the household's time zone (TIME_ZONE, server-only).

export function timeZone(): string {
  const tz = process.env.TIME_ZONE?.trim() || "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

// Milliseconds the zone is ahead of UTC at the given instant.
function offsetMs(at: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

// The instant local midnight began today in the zone.
export function startOfToday(tz = timeZone(), now = new Date()): Date {
  const local = new Date(now.getTime() + offsetMs(now, tz));
  const midnightAsUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  // Recheck the offset at midnight itself in case a DST change happened since.
  const guess = new Date(midnightAsUtc - offsetMs(now, tz));
  return new Date(midnightAsUtc - offsetMs(guess, tz));
}
