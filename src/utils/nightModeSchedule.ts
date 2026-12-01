export const DEFAULT_NIGHT_MODE_START = '22:00';
export const DEFAULT_NIGHT_MODE_END = '06:00';

export function normalizeNightTime(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;
}

function minutesOfDay(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

export function resolveScheduledNightTheme(start: string, end: string, now: Date): 'dark' | 'light' {
  const from = minutesOfDay(normalizeNightTime(start, DEFAULT_NIGHT_MODE_START));
  const until = minutesOfDay(normalizeNightTime(end, DEFAULT_NIGHT_MODE_END));
  const minute = now.getHours() * 60 + now.getMinutes();
  // 起点包含当前分钟，终点恢复浅色；跨午夜时分成两段。
  const dark = from <= until ? minute >= from && minute < until : minute >= from || minute < until;
  return dark ? 'dark' : 'light';
}
