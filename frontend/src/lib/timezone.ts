export const BUSINESS_TIME_ZONE = "Asia/Karachi";
export const RESERVATION_ARCHIVE_DELAY_MS = 12 * 60 * 60 * 1000;

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

export function pakistanDateKey(value: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function pakistanDayRange(dateKey: string): { start: Date; end: Date } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    return null;
  }

  const startUtc = Date.UTC(year, month - 1, day) - PKT_OFFSET_MS;
  return {
    start: new Date(startUtc),
    end: new Date(startUtc + 24 * 60 * 60 * 1000 - 1),
  };
}

export function pakistanStartOfDay(value: Date = new Date()): Date {
  const range = pakistanDayRange(pakistanDateKey(value));
  if (!range) throw new Error("Could not calculate the Pakistan calendar day.");
  return range.start;
}

export function pakistanStartOfWeek(value: Date = new Date()): Date {
  const key = pakistanDateKey(value);
  const [year, month, day] = key.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const daysSinceMonday = weekday === 0 ? 6 : weekday - 1;
  const monday = new Date(Date.UTC(year, month - 1, day - daysSinceMonday));
  const mondayKey = [
    monday.getUTCFullYear(),
    String(monday.getUTCMonth() + 1).padStart(2, "0"),
    String(monday.getUTCDate()).padStart(2, "0"),
  ].join("-");
  const range = pakistanDayRange(mondayKey);
  if (!range) throw new Error("Could not calculate the Pakistan calendar week.");
  return range.start;
}

export function pakistanStartOfMonth(value: Date = new Date()): Date {
  const [year, month] = pakistanDateKey(value).split("-");
  const range = pakistanDayRange(`${year}-${month}-01`);
  if (!range) throw new Error("Could not calculate the Pakistan calendar month.");
  return range.start;
}

export function pakistanDateTimeToIso(date: string, time: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    throw new Error("A valid Pakistan date and time is required.");
  }
  const value = new Date(`${date}T${time}:00+05:00`);
  if (
    Number.isNaN(value.getTime()) ||
    pakistanDateKey(value) !== date ||
    new Intl.DateTimeFormat("en-GB", {
      timeZone: BUSINESS_TIME_ZONE,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(value) !== time
  ) {
    throw new Error("A valid Pakistan date and time is required.");
  }
  return value.toISOString();
}

export function formatPakistanDateTime(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-PK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: BUSINESS_TIME_ZONE,
  }).format(date);
}

export function isReservationExpired(reservedAt: string | Date, now: Date = new Date()): boolean {
  const reservedAtMs =
    reservedAt instanceof Date ? reservedAt.getTime() : new Date(reservedAt).getTime();
  return (
    Number.isFinite(reservedAtMs) &&
    reservedAtMs <= now.getTime() - RESERVATION_ARCHIVE_DELAY_MS
  );
}
