/**
 * Pure countdown calculator for the weekly Wednesday 9:00 AM America/New_York
 * (Asheville, NC) shipping cutoff. Uses Intl.DateTimeFormat so EST/EDT DST
 * transitions are handled accurately regardless of the visitor's local timezone.
 */

const BATCH_TIME_ZONE = 'America/New_York';
const BATCH_WEEKDAY = 3; // Wednesday (Sun=0 .. Sat=6)
const BATCH_HOUR = 9;
const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const nyPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: BATCH_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function getNyParts(utcMs) {
  const parts = nyPartsFormatter.formatToParts(new Date(utcMs));
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    weekday: WEEKDAY_INDEX[map.weekday],
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

function nyWallClockToUtcMs(year, month, day, hour, minute = 0, second = 0) {
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  let guess = targetAsUtc;
  for (let i = 0; i < 3; i++) {
    const actual = getNyParts(guess);
    const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
    const diff = targetAsUtc - actualAsUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

/**
 * Returns the UTC epoch ms of the next upcoming Wednesday 9:00 AM ET.
 */
export function getNextBatchCutoffMs(nowMs = Date.now()) {
  const ny = getNyParts(nowMs);
  let daysAhead = (BATCH_WEEKDAY - ny.weekday + 7) % 7;
  if (daysAhead === 0 && (ny.hour > BATCH_HOUR || (ny.hour === BATCH_HOUR && (ny.minute > 0 || ny.second > 0)))) {
    daysAhead = 7;
  }
  const targetCalendar = new Date(Date.UTC(ny.year, ny.month - 1, ny.day + daysAhead));
  const cutoffMs = nyWallClockToUtcMs(
    targetCalendar.getUTCFullYear(),
    targetCalendar.getUTCMonth() + 1,
    targetCalendar.getUTCDate(),
    BATCH_HOUR,
    0,
    0,
  );
  // If we hit the exact second of cutoff, roll cleanly to next week
  if (cutoffMs <= nowMs) {
    const nextWeek = new Date(Date.UTC(ny.year, ny.month - 1, ny.day + daysAhead + 7));
    return nyWallClockToUtcMs(
      nextWeek.getUTCFullYear(),
      nextWeek.getUTCMonth() + 1,
      nextWeek.getUTCDate(),
      BATCH_HOUR,
      0,
      0,
    );
  }
  return cutoffMs;
}

/**
 * Formats the remaining time until the next Wednesday 9:00 AM ET batch cutoff.
 */
export function formatBatchCountdown(nowMs = Date.now()) {
  const diffSec = Math.max(1, Math.floor((getNextBatchCutoffMs(nowMs) - nowMs) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;

  if (days > 0) {
    return `Next batch ships in ${days}d ${hours}h ${mins}m ${secs}s`;
  }
  if (hours > 0) {
    return `Next batch ships in ${hours}h ${mins}m ${secs}s`;
  }
  return `Next batch ships in ${mins}m ${secs}s`;
}
