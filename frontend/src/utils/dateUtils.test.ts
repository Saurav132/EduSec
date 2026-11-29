// @ts-ignore
import { describe, it } from 'node:test';
// @ts-ignore
import assert from 'node:assert';
import {
  formatIstDateTime,
  formatIstDate,
  formatIstTime,
  formatIstClock,
  formatRelativeTime,
  parseDate,
  IST_TIMEZONE,
} from './dateUtils.ts';

describe('EduSec IST Date & Time Utility Tests', () => {
  it('should verify standard UTC timestamp of 2026-11-12T04:58:39Z converts to 12 Nov 2026, 10:28:39 IST', () => {
    const utcTimestamp = '2026-11-12T04:58:39Z';
    const formatted = formatIstDateTime(utcTimestamp);
    assert.strictEqual(formatted, '12 Nov 2026, 10:28:39 IST');
  });

  it('should handle midnight date rollover across timezone boundaries', () => {
    // 20:00:00 UTC on Nov 11 corresponds to 01:30:00 IST on Nov 12 (UTC + 05:30)
    const utcEvening = '2026-11-11T20:00:00Z';
    const formatted = formatIstDateTime(utcEvening);
    assert.strictEqual(formatted, '12 Nov 2026, 01:30:00 IST');

    // 23:45:00 UTC on Nov 11 corresponds to 05:15:00 IST on Nov 12
    const lateUtc = '2026-11-11T23:45:00Z';
    assert.strictEqual(formatIstDateTime(lateUtc), '12 Nov 2026, 05:15:00 IST');
  });

  it('should correctly parse ISO-8601 timestamps with explicit positive and negative offsets', () => {
    // Both timestamps represent the exact same absolute point in time as 2026-11-12T04:58:39Z
    const positiveOffset = '2026-11-12T05:58:39+01:00'; // CET (UTC+1)
    const negativeOffset = '2026-11-11T23:58:39-05:00'; // EST (UTC-5)
    const istOffset = '2026-11-12T10:28:39+05:30';       // IST directly

    assert.strictEqual(formatIstDateTime(positiveOffset), '12 Nov 2026, 10:28:39 IST');
    assert.strictEqual(formatIstDateTime(negativeOffset), '12 Nov 2026, 10:28:39 IST');
    assert.strictEqual(formatIstDateTime(istOffset), '12 Nov 2026, 10:28:39 IST');
  });

  it('should handle null, undefined, empty, and invalid timestamps gracefully', () => {
    assert.strictEqual(formatIstDateTime(null), '—');
    assert.strictEqual(formatIstDateTime(undefined), '—');
    assert.strictEqual(formatIstDateTime(''), '—');
    assert.strictEqual(formatIstDateTime('   '), '—');
    assert.strictEqual(formatIstDateTime('not-a-valid-timestamp'), '—');

    // Custom fallback support
    assert.strictEqual(formatIstDateTime(null, { fallback: 'N/A' }), 'N/A');
    assert.strictEqual(formatIstDate(null, { fallback: 'None' }), 'None');
    assert.strictEqual(formatIstTime(undefined, { fallback: '00:00:00' }), '00:00:00');
  });

  it('should format date-only and time-only components in IST', () => {
    const timestamp = '2026-11-12T04:58:39Z';
    assert.strictEqual(formatIstDate(timestamp), '12 Nov 2026');
    assert.strictEqual(formatIstTime(timestamp), '10:28:39 IST');
    assert.strictEqual(formatIstTime(timestamp, { includeSuffix: false }), '10:28:39');
    assert.strictEqual(formatIstTime(timestamp, { includeSeconds: false, includeSuffix: true }), '10:28 IST');
  });

  it('should format dashboard header clock accurately in IST', () => {
    const fixedNow = new Date('2026-11-12T04:58:39Z');
    const clockDisplay = formatIstClock(fixedNow);
    assert.strictEqual(clockDisplay, '12 Nov 2026, 10:28:39 IST');
  });

  it('should format event, alert, and incident timestamps consistently', () => {
    // 1. Security Event timestamp
    const eventTimestamp = '2026-10-16T10:00:00Z'; // 15:30:00 IST
    assert.strictEqual(formatIstDateTime(eventTimestamp), '16 Oct 2026, 15:30:00 IST');

    // 2. Alert creation timestamp
    const alertCreatedAt = '2026-10-15T04:22:00.000Z'; // 09:52:00 IST
    assert.strictEqual(formatIstDateTime(alertCreatedAt), '15 Oct 2026, 09:52:00 IST');

    // 3. Incident creation and update timestamps
    const incidentCreatedAt = '2026-10-14T08:00:00Z'; // 13:30:00 IST
    const incidentUpdatedAt = '2026-10-14T10:15:00Z'; // 15:45:00 IST
    assert.strictEqual(formatIstDateTime(incidentCreatedAt), '14 Oct 2026, 13:30:00 IST');
    assert.strictEqual(formatIstDateTime(incidentUpdatedAt), '14 Oct 2026, 15:45:00 IST');

    // 4. Incident timeline & notes
    const timelineTimestamp = '2026-10-15T05:05:00.000Z'; // 10:35:00 IST
    assert.strictEqual(formatIstDateTime(timelineTimestamp), '15 Oct 2026, 10:35:00 IST');
  });

  it('should calculate relative time correctly based on absolute duration', () => {
    const baseNow = new Date('2026-11-12T10:30:00Z');

    // 30 seconds ago
    assert.strictEqual(formatRelativeTime('2026-11-12T10:29:30Z', baseNow), 'just now');

    // 15 minutes ago
    assert.strictEqual(formatRelativeTime('2026-11-12T10:15:00Z', baseNow), '15m ago');

    // 3 hours ago
    assert.strictEqual(formatRelativeTime('2026-11-12T07:30:00Z', baseNow), '3h ago');

    // 4 days ago
    assert.strictEqual(formatRelativeTime('2026-11-08T10:30:00Z', baseNow), '4d ago');

    // Older than 30 days falls back to formatIstDate
    assert.strictEqual(formatRelativeTime('2026-09-01T10:00:00Z', baseNow), '01 Sept 2026');
  });

  it('should verify parseDate supports epoch numbers and Date instances without double-conversion', () => {
    const epochMillis = 1794459519000; // 2026-11-12T04:58:39.000Z
    const fromEpoch = parseDate(epochMillis);
    assert.ok(fromEpoch instanceof Date);
    assert.strictEqual(formatIstDateTime(fromEpoch), '12 Nov 2026, 10:28:39 IST');

    const fromDate = parseDate(new Date('2026-11-12T04:58:39Z'));
    assert.ok(fromDate instanceof Date);
    assert.strictEqual(formatIstDateTime(fromDate), '12 Nov 2026, 10:28:39 IST');
  });

  it('should expose IST_TIMEZONE as Asia/Kolkata', () => {
    assert.strictEqual(IST_TIMEZONE, 'Asia/Kolkata');
  });
});
