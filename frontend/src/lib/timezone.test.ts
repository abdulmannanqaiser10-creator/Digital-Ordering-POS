import assert from "node:assert/strict";
import test from "node:test";
import {
  formatPakistanDateTime,
  isReservationExpired,
  pakistanDateKey,
  pakistanDateTimeToIso,
  pakistanDayRange,
  pakistanStartOfWeek,
  RESERVATION_ARCHIVE_DELAY_MS,
} from "./timezone";

test("reservation expiry starts at exactly 12 hours in the past", () => {
  const now = new Date("2026-12-01T10:00:00.000Z");
  const expiredAt = new Date(now.getTime() - RESERVATION_ARCHIVE_DELAY_MS);
  const notExpiredAt = new Date(expiredAt.getTime() + 1);

  assert.equal(isReservationExpired(expiredAt, now), true);
  assert.equal(isReservationExpired(notExpiredAt, now), false);
});

test("reservation date and time input is interpreted in Pakistan time", () => {
  const iso = pakistanDateTimeToIso("2026-12-01", "18:30");

  assert.equal(iso, "2026-12-01T13:30:00.000Z");
  assert.equal(pakistanDateKey(new Date(iso)), "2026-12-01");
  assert.match(formatPakistanDateTime(iso), /6:30/);
});

test("Pakistan day ranges use UTC+05:00 boundaries and reject invalid dates", () => {
  const range = pakistanDayRange("2026-12-01");

  assert.equal(range?.start.toISOString(), "2026-11-30T19:00:00.000Z");
  assert.equal(range?.end.toISOString(), "2026-12-01T18:59:59.999Z");
  assert.equal(pakistanDayRange("2026-02-30"), null);
});

test("week starts on Monday in the Asia/Karachi calendar", () => {
  assert.equal(
    pakistanStartOfWeek(new Date("2026-12-01T10:00:00.000Z")).toISOString(),
    "2026-11-29T19:00:00.000Z"
  );
  assert.equal(pakistanDateKey(new Date("2026-11-30T20:00:00.000Z")), "2026-12-01");
});
