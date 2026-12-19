export const CAIRO_TIMEZONE = 'Africa/Cairo';

interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const cairoPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: CAIRO_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function getCairoParts(date: Date): DateParts {
  const parts = cairoPartsFormatter.formatToParts(date);
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of parts) {
    const val = Number(part.value);
    if (part.type === 'year') year = val;
    else if (part.type === 'month') month = val;
    else if (part.type === 'day') day = val;
    else if (part.type === 'hour') hour = val === 24 ? 0 : val;
    else if (part.type === 'minute') minute = val;
    else if (part.type === 'second') second = val;
  }
  return { year, month, day, hour, minute, second };
}

/**
 * Convert a wall-clock date/time in Africa/Cairo to exact UTC epoch milliseconds.
 * Performs a 2-pass offset resolution so DST transitions (Egypt DST spring/fall) are exact.
 */
export function cairoWallTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0
): number {
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  let guess = targetAsUtc;
  for (let i = 0; i < 2; i += 1) {
    const parts = getCairoParts(new Date(guess));
    const representedAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      ms
    );
    const diff = representedAsUtc - targetAsUtc;
    guess -= diff;
    if (diff === 0) break;
  }
  return guess;
}

export function getCairoDayKey(input: Date | number | { seconds: number } | null | undefined): string {
  let d: Date;
  if (!input) {
    d = new Date();
  } else if (input instanceof Date) {
    d = input;
  } else if (typeof input === 'number') {
    d = new Date(input);
  } else {
    d = new Date(input.seconds * 1000);
  }
  const { year, month, day } = getCairoParts(d);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getCairoMonthKey(input: Date | number | { seconds: number } | null | undefined): string {
  return getCairoDayKey(input).slice(0, 7);
}

export function parseDayKey(dayKey: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey.trim());
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }
  const parts = getCairoParts(new Date());
  return { year: parts.year, month: parts.month, day: parts.day };
}

export function parseMonthKey(monthKey: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month >= 1 && month <= 12) {
      return { year, month };
    }
  }
  const parts = getCairoParts(new Date());
  return { year: parts.year, month: parts.month };
}

export function shiftCairoDayKey(dayKey: string, deltaDays: number): string {
  const { year, month, day } = parseDayKey(dayKey);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

export function shiftCairoMonthKey(monthKey: string, deltaMonths: number): string {
  const { year, month } = parseMonthKey(monthKey);
  const dt = new Date(Date.UTC(year, month - 1 + deltaMonths, 15, 12, 0, 0));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function getCairoDayRange(dayKey: string): { startMs: number; endMs: number } {
  const { year, month, day } = parseDayKey(dayKey);
  const nextDayKey = shiftCairoDayKey(
    `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    1
  );
  const next = parseDayKey(nextDayKey);
  return {
    startMs: cairoWallTimeToUtcMs(year, month, day, 0, 0, 0, 0),
    endMs: cairoWallTimeToUtcMs(next.year, next.month, next.day, 0, 0, 0, 0),
  };
}

export function getCairoMonthRange(monthKey: string): { startMs: number; endMs: number } {
  const { year, month } = parseMonthKey(monthKey);
  const nextMonthKey = shiftCairoMonthKey(
    `${year}-${String(month).padStart(2, '0')}`,
    1
  );
  const next = parseMonthKey(nextMonthKey);
  return {
    startMs: cairoWallTimeToUtcMs(year, month, 1, 0, 0, 0, 0),
    endMs: cairoWallTimeToUtcMs(next.year, next.month, 1, 0, 0, 0, 0),
  };
}

export function isSameCairoDay(
  ts: { seconds: number } | null | undefined,
  referenceMs: number = Date.now()
): boolean {
  if (!ts) return true; // Optimistic offline write timestamp not resolved yet
  return getCairoDayKey(ts) === getCairoDayKey(referenceMs);
}

export function isSameCairoMonth(
  ts: { seconds: number } | null | undefined,
  referenceMs: number = Date.now()
): boolean {
  if (!ts) return true; // Optimistic offline write timestamp not resolved yet
  return getCairoMonthKey(ts) === getCairoMonthKey(referenceMs);
}

export function formatCairoTime(
  ts: { seconds: number } | null | undefined,
  lang: 'ar' | 'en' = 'ar'
): string {
  const d = ts ? new Date(ts.seconds * 1000) : new Date();
  return d.toLocaleTimeString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
    timeZone: CAIRO_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatCairoDateTime(
  timestampMs: number,
  lang: 'ar' | 'en' = 'ar'
): string {
  const dayKey = getCairoDayKey(timestampMs);
  const timeStr = new Date(timestampMs).toLocaleTimeString(
    lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US',
    {
      timeZone: CAIRO_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
    }
  );
  return `${dayKey} ${timeStr}`;
}

export function formatCairoNoonDate(dayKey: string): Date {
  const { year, month, day } = parseDayKey(dayKey);
  return new Date(cairoWallTimeToUtcMs(year, month, day, 12, 0, 0, 0));
}

export function formatCairoEndOfDayDate(dayKey: string): Date {
  const { year, month, day } = parseDayKey(dayKey);
  return new Date(cairoWallTimeToUtcMs(year, month, day, 23, 59, 59, 999));
}

export function addDaysCairoKey(days: number, fromMs: number = Date.now()): string {
  return shiftCairoDayKey(getCairoDayKey(fromMs), days);
}

export function getCairoWeekdayShort(dayKey: string, lang: 'ar' | 'en'): string {
  const { year, month, day } = parseDayKey(dayKey);
  const dt = new Date(cairoWallTimeToUtcMs(year, month, day, 12, 0, 0, 0));
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
    timeZone: CAIRO_TIMEZONE,
    weekday: 'short',
  }).format(dt);
}

export function getCairoMonthShort(monthKey: string, lang: 'ar' | 'en'): string {
  const { year, month } = parseMonthKey(monthKey);
  const dt = new Date(cairoWallTimeToUtcMs(year, month, 15, 12, 0, 0, 0));
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
    timeZone: CAIRO_TIMEZONE,
    month: 'short',
  }).format(dt);
}
