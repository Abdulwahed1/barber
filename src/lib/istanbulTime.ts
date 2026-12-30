import type { AvailabilityResult, Booking, BreakItem, DaySchedule, ShopConfig } from '../types';

const ISTANBUL_TZ = 'Europe/Istanbul';

export interface IstanbulNow {
  dateStr: string;
  tomorrowStr: string;
  minutesSinceMidnight: number;
  weekday: number; // 0=Sunday..6=Saturday
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const AR_WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const AR_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export function getIstanbulNow(nowDate: Date = new Date()): IstanbulNow {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ISTANBUL_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(nowDate);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const year = Number(get('year'));
  const month = Number(get('month'));
  const day = Number(get('day'));
  let hour = Number(get('hour'));
  if (hour === 24) hour = 0;
  const minute = Number(get('minute'));
  const weekdayStr = get('weekday');

  const pad = (n: number) => String(n).padStart(2, '0');
  const dateStr = `${year}-${pad(month)}-${pad(day)}`;

  const tomorrowUtc = new Date(Date.UTC(year, month - 1, day + 1));
  const tomorrowStr = `${tomorrowUtc.getUTCFullYear()}-${pad(tomorrowUtc.getUTCMonth() + 1)}-${pad(
    tomorrowUtc.getUTCDate()
  )}`;

  return {
    dateStr,
    tomorrowStr,
    minutesSinceMidnight: hour * 60 + minute,
    weekday: WEEKDAY_MAP[weekdayStr] ?? 0,
  };
}

export function getWeekdayOfDateStr(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function formatMinutes12h(minutes: number): string {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const min = normalized % 60;
  const period = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(min).padStart(2, '0')} ${period}`;
}

export function formatDurationAr(minutes: number): string {
  if (minutes < 60) return `${minutes} دقيقة`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (m === 0) return h === 1 ? 'ساعة واحدة' : `${h} ساعات`;
  return h === 1 ? `ساعة و ${m} دقيقة` : `${h} ساعات و ${m} دقيقة`;
}

export function formatDateAr(dateStr: string, todayStr: string, tomorrowStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const weekday = AR_WEEKDAYS[getWeekdayOfDateStr(dateStr)];
  const monthName = AR_MONTHS[(m || 1) - 1] || '';
  const base = `${weekday} ${d} ${monthName} ${y}`;
  if (dateStr === todayStr) return `اليوم · ${base}`;
  if (dateStr === tomorrowStr) return `غداً · ${base}`;
  return base;
}

export function getIstanbulDateAfterDays(days: number, nowDate: Date = new Date()): {
  dateStr: string;
  untilMs: number;
} {
  const { dateStr: todayStr } = getIstanbulNow(nowDate);
  const [y, m, d] = todayStr.split('-').map(Number);
  const targetUtc = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n: number) => String(n).padStart(2, '0');
  const dateStr = `${targetUtc.getUTCFullYear()}-${pad(targetUtc.getUTCMonth() + 1)}-${pad(
    targetUtc.getUTCDate()
  )}`;
  return {
    dateStr,
    untilMs: nowDate.getTime() + days * 24 * 60 * 60 * 1000,
  };
}

export function formatBanDateAr(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const weekday = AR_WEEKDAYS[getWeekdayOfDateStr(dateStr)];
  const monthName = AR_MONTHS[(m || 1) - 1] || '';
  return `${weekday} ${d} ${monthName} ${y} (${dateStr})`;
}

export function getOrCreateDeviceId(): string {
  const fallbackId = 'dev_fallback_device';
  if (typeof window === 'undefined') return fallbackId;
  try {
    const key = 'royal_barber_device_id';
    const existing = window.localStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{8,128}$/.test(existing)) {
      return existing;
    }
    const buf = crypto.getRandomValues(new Uint32Array(3));
    const created = `dev_${buf[0].toString(36)}${buf[1].toString(36)}${buf[2].toString(36)}`;
    window.localStorage.setItem(key, created);
    return created;
  } catch {
    return fallbackId;
  }
}

export function normalizePhone(raw: string): string {
  const arabicDigits = raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  let digits = arabicDigits.replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('90') && digits.length === 12) {
    digits = '0' + digits.slice(2);
  } else if (digits.length === 10 && digits.startsWith('5')) {
    digits = '0' + digits;
  }
  return digits;
}

export function isValidPhone(raw: string): boolean {
  const normalized = normalizePhone(raw);
  return normalized.length >= 8 && normalized.length <= 15;
}

export function parseTurkishMobilePhone(raw: string):
  | { valid: true; local: string; e164: string }
  | { valid: false; error: string } {
  const arabicDigits = raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const trimmed = arabicDigits.trim();
  if (!trimmed) {
    return { valid: false, error: 'يرجى إدخال رقم الجوال التركي.' };
  }
  let digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+') && !digits.startsWith('90')) {
    return {
      valid: false,
      error: 'يُسمح بأرقام الجوال التركية فقط (+90 5XX XXX XX XX).',
    };
  }
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
    if (!digits.startsWith('90')) {
      return {
        valid: false,
        error: 'يُسمح بأرقام الجوال التركية فقط (+90 5XX XXX XX XX).',
      };
    }
  }
  if (digits.startsWith('90')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (!/^5[0-9]{9}$/.test(digits)) {
    return {
      valid: false,
      error: 'يُسمح بأرقام الجوال التركية فقط (مثال: 05XXXXXXXXX أو +905XXXXXXXXX).',
    };
  }
  return {
    valid: true,
    local: '0' + digits,
    e164: '+90' + digits,
  };
}

export function formatWhatsApp90(raw: string): string | null {
  const arabicDigits = raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  let digits = arabicDigits.replace(/\D/g, '');
  if (digits.length < 7) return null;
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('90') && digits.length >= 12) {
    return digits;
  }
  if (digits.startsWith('0')) {
    return '90' + digits.slice(1);
  }
  return '90' + digits;
}

export function normalizeServiceName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getBreaksForDate(breaks: BreakItem[], dateStr: string): BreakItem[] {
  return breaks.filter((b) => {
    if (!b.active) return false;
    if (b.type === 'daily') return true;
    return b.dateStr === dateStr;
  });
}

export function checkSlotAvailability(params: {
  dateStr: string;
  startMin: number;
  durationMin: number;
  shopConfig: ShopConfig;
  breaks: BreakItem[];
  daySchedule: DaySchedule | null;
  nowIstanbul: IstanbulNow;
}): AvailabilityResult {
  const { dateStr, startMin, durationMin, shopConfig, breaks, daySchedule, nowIstanbul } = params;
  const endMin = startMin + durationMin;

  const weekday = getWeekdayOfDateStr(dateStr);
  if (shopConfig.closedWeekdays.includes(weekday) || shopConfig.closedDates.includes(dateStr)) {
    return {
      available: false,
      reason: 'closed',
      message: 'المحل مغلق في هذا اليوم',
    };
  }

  if (startMin < shopConfig.openMinutes || endMin > shopConfig.closeMinutes) {
    return {
      available: false,
      reason: 'outside_hours',
      message: `المحل مغلق (الدوام من ${formatMinutes12h(shopConfig.openMinutes)} إلى ${formatMinutes12h(
        shopConfig.closeMinutes
      )})`,
    };
  }

  if (dateStr < nowIstanbul.dateStr || (dateStr === nowIstanbul.dateStr && startMin <= nowIstanbul.minutesSinceMidnight)) {
    return {
      available: false,
      reason: 'past',
      message: 'وقت مضى',
    };
  }

  const dayBreaks = getBreaksForDate(breaks, dateStr);
  for (const br of dayBreaks) {
    if (startMin < br.endMin && endMin > br.startMin) {
      return {
        available: false,
        reason: 'break',
        message: `راحة (${br.title}) من ${formatMinutes12h(br.startMin)} إلى ${formatMinutes12h(br.endMin)}`,
      };
    }
  }

  if (daySchedule?.slots) {
    for (const slot of Object.values(daySchedule.slots)) {
      if (slot.st === 'waiting' || slot.st === 'in_progress') {
        if (startMin < slot.e && endMin > slot.s) {
          return {
            available: false,
            reason: 'booked',
            message: 'محجوزة',
          };
        }
      }
    }
  }

  return {
    available: true,
    startMin,
    endMin,
    message: `فاضية من ${formatMinutes12h(startMin)} إلى ${formatMinutes12h(endMin)}`,
  };
}

export function findNearestAvailableSlot(params: {
  dateStr: string;
  durationMin: number;
  shopConfig: ShopConfig;
  breaks: BreakItem[];
  daySchedule: DaySchedule | null;
  nowIstanbul: IstanbulNow;
}): number | null {
  const { dateStr, durationMin, shopConfig, nowIstanbul } = params;

  let startCandidate = shopConfig.openMinutes;
  if (dateStr === nowIstanbul.dateStr) {
    const nextTenMin = Math.ceil((nowIstanbul.minutesSinceMidnight + 1) / 10) * 10;
    startCandidate = Math.max(shopConfig.openMinutes, nextTenMin);
  }

  for (let m = startCandidate; m + durationMin <= shopConfig.closeMinutes; m += 10) {
    const res = checkSlotAvailability({
      ...params,
      startMin: m,
    });
    if (res.available) {
      return m;
    }
  }
  return null;
}

export interface QueueTurnProjection {
  expectedStartMin: number;
  isDelayed: boolean;
  aheadCount: number;
  isTurnApproaching: boolean;
}

export function computeQueueProjection(
  booking: Booking,
  daySchedule: DaySchedule | null,
  nowIstanbul: IstanbulNow
): QueueTurnProjection {
  const defaultResult: QueueTurnProjection = {
    expectedStartMin: booking.startMin,
    isDelayed: false,
    aheadCount: 0,
    isTurnApproaching: false,
  };

  if (!daySchedule || booking.status !== 'waiting') {
    return defaultResult;
  }

  const activeSlots = Object.entries(daySchedule.slots)
    .filter(([, s]) => s.st === 'in_progress' || s.st === 'waiting')
    .sort((a, b) => a[1].s - b[1].s || a[1].q - b[1].q);

  const myIndex = activeSlots.findIndex(([id]) => id === booking.id);
  if (myIndex === -1) return defaultResult;

  const aheadCount = myIndex;
  let cursor = 0;

  for (let i = 0; i <= myIndex; i++) {
    const [id, slot] = activeSlots[i];
    const duration = Math.max(5, slot.e - slot.s);

    if (slot.st === 'in_progress') {
      const startedAt = slot.as !== undefined && slot.as >= 0 ? slot.as : slot.s;
      const projectedEnd = startedAt + duration;
      const nowBound = booking.dateStr === nowIstanbul.dateStr ? nowIstanbul.minutesSinceMidnight : 0;
      cursor = Math.max(projectedEnd, nowBound);
    } else {
      const nowBound = booking.dateStr === nowIstanbul.dateStr ? nowIstanbul.minutesSinceMidnight : 0;
      const projectedStart = Math.max(slot.s, cursor, nowBound);
      if (id === booking.id) {
        const isDelayed = projectedStart >= booking.startMin + 2;
        const minutesRemaining = projectedStart - nowBound;
        const isTurnApproaching =
          aheadCount === 1 &&
          booking.dateStr === nowIstanbul.dateStr &&
          minutesRemaining <= 30;
        return {
          expectedStartMin: projectedStart,
          isDelayed,
          aheadCount,
          isTurnApproaching,
        };
      }
      cursor = projectedStart + duration;
    }
  }

  return defaultResult;
}
