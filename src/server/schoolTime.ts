import type { SchoolTimezone } from '../types/app.ts';

const IANA_TIMEZONES: Record<SchoolTimezone, string> = {
  WIB: 'Asia/Jakarta',
  WITA: 'Asia/Makassar',
  WIT: 'Asia/Jayapura',
};

export interface SchoolLocalNow {
  dateIso: string; // YYYY-MM-DD
  dateDisplay: string; // DD/MM/YYYY
  monthIso: string; // YYYY-MM
  timeHms: string; // HH:mm:ss
  timeHm: string; // HH:mm
  weekdayIso: number; // 1 = Senin .. 7 = Minggu
}

export function getIanaTimezone(zona: SchoolTimezone): string {
  return IANA_TIMEZONES[zona] || 'Asia/Jakarta';
}

export function getSchoolNow(zona: SchoolTimezone, now = new Date()): SchoolLocalNow {
  const timeZone = getIanaTimezone(zona);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(now);

  const map = new Map<string, string>();
  for (const p of parts) {
    if (p.type !== 'literal') {
      map.set(p.type, p.value);
    }
  }

  const year = map.get('year') || '2026';
  const month = map.get('month') || '01';
  const day = map.get('day') || '01';
  const hour = map.get('hour') || '00';
  const minute = map.get('minute') || '00';
  const second = map.get('second') || '00';
  const weekdayStr = (map.get('weekday') || 'Mon').toLowerCase();

  const weekdayLookup: Record<string, number> = {
    mon: 1,
    tue: 2,
    wed: 3,
    thu: 4,
    fri: 5,
    sat: 6,
    sun: 7,
  };

  return {
    dateIso: `${year}-${month}-${day}`,
    dateDisplay: `${day}/${month}/${year}`,
    monthIso: `${year}-${month}`,
    timeHms: `${hour}:${minute}:${second}`,
    timeHm: `${hour}:${minute}`,
    weekdayIso: weekdayLookup[weekdayStr.slice(0, 3)] || 1,
  };
}

export function formatIsoInSchoolTz(
  isoTimestamp: string | null | undefined,
  zona: SchoolTimezone
): string | null {
  if (!isoTimestamp) return null;
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return null;

  const timeZone = getIanaTimezone(zona);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const hour = parts.find((p) => p.type === 'hour')?.value || '00';
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hour}:${minute}`;
}

export function isTimeAfterThreshold(currentHms: string, thresholdTime: string): boolean {
  const normThreshold =
    thresholdTime.trim().length === 5 ? `${thresholdTime.trim()}:00` : thresholdTime.trim();
  return currentHms > normThreshold;
}
