export function formatYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseYMD(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDaysYMD(ymd: string, delta: number): string {
  const d = parseYMD(ymd);
  d.setDate(d.getDate() + delta);
  return formatYMD(d);
}

export function buildRollingWindow(
  anchorDate: string,
  totalDays: number,
  locale: string
): {
  windowStart: string;
  windowEnd: string;
  windowDates: string[];
  rangeLabel: string;
} {
  const anchor = parseYMD(anchorDate);
  const mondayOffset = (anchor.getDay() + 6) % 7;
  const anchorMonday = addDaysYMD(anchorDate, -mondayOffset);
  const start = addDaysYMD(anchorMonday, -14); // 2 weeks before anchor's week
  const dates: string[] = [];
  for (let i = 0; i < totalDays; i++) {
    dates.push(addDaysYMD(start, i));
  }
  const end = dates[dates.length - 1];
  const startDate = parseYMD(start);
  const endDate = parseYMD(end);
  const sameMonth =
    startDate.getFullYear() === endDate.getFullYear() &&
    startDate.getMonth() === endDate.getMonth();
  const sameYear = startDate.getFullYear() === endDate.getFullYear();
  const rangeLabel = sameMonth
    ? startDate.toLocaleString(locale, { month: "long", year: "numeric" })
    : sameYear
      ? `${startDate.toLocaleString(locale, { month: "short", year: "numeric" })} – ${endDate.toLocaleString(locale, { month: "short" })}`
      : `${startDate.toLocaleString(locale, { month: "short", year: "numeric" })} – ${endDate.toLocaleString(locale, { month: "short", year: "numeric" })}`;
  return { windowStart: start, windowEnd: end, windowDates: dates, rangeLabel };
}
