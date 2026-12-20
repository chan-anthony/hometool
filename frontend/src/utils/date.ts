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

export function getMonthBounds(year: number, monthIndex: number): { start: string; end: string } {
  return {
    start: formatYMD(new Date(year, monthIndex, 1)),
    end: formatYMD(new Date(year, monthIndex + 1, 0)),
  };
}
