// Typed class times. Same rules as clock() in backend/app/schedule.py, so a
// time typed on the phone reads like one read from a schedule photo.

const CLOCK = /^(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?\s*m?\.?)?$/i;

/** "14:05", "2:05 PM", "2pm" or "9:00 a.m." -> "HH:MM" (24-hour); "" when it is not a time. */
export function parseClock(text: string): string {
  const match = CLOCK.exec(text.trim());
  if (!match) return "";
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  const half = (match[3] ?? "").toLowerCase();
  if (half) {
    if (hour < 1 || hour > 12) return "";
    hour = (hour % 12) + (half === "p" ? 12 : 0);
  } else if (match[2] === undefined) {
    return ""; // a bare "9" is not a time
  }
  if (hour > 23 || minute > 59) return "";
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}
