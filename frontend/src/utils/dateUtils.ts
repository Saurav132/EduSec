/**
 * Standardized Indian Standard Time (IST) Date & Time Formatting Utilities for EduSec.
 *
 * Enforces consistent representation in IANA timezone 'Asia/Kolkata' (UTC+05:30)
 * across the entire EduSec SOC dashboard, event ingestion tables, alert triggers,
 * incident cases, forensic notes, activity timeline feeds, and telemetry charts.
 *
 * Guarantees:
 * 1. Underlying storage and API communication remain pure canonical UTC.
 * 2. Deterministic parsing of ISO-8601 strings (Z, explicit offsets, milliseconds).
 * 3. Graceful handling of null, undefined, and malformed inputs with fallback strings.
 * 4. Prevention of double-timezone conversions.
 */

export const IST_TIMEZONE = 'Asia/Kolkata';

export interface FormatDateTimeOptions {
  includeSeconds?: boolean;
  includeSuffix?: boolean;
  fallback?: string;
}

export interface FormatTimeOptions {
  includeSeconds?: boolean;
  includeSuffix?: boolean;
  fallback?: string;
}

export interface FormatDateOptions {
  fallback?: string;
}

/**
 * Safely parses any date/timestamp representation into a valid Date object.
 * Returns null if the value is null, undefined, empty, or unparseable.
 */
export function parseDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    const d = new Date(trimmed);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * Formats a timestamp into standard IST date-time display:
 * Example: "12 Nov 2026, 10:28:39 IST"
 */
export function formatIstDateTime(
  value: string | number | Date | null | undefined,
  options: FormatDateTimeOptions = {}
): string {
  const d = parseDate(value);
  if (!d) {
    return options.fallback ?? '—';
  }

  const includeSeconds = options.includeSeconds ?? true;
  const includeSuffix = options.includeSuffix ?? true;

  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: includeSeconds ? '2-digit' : undefined,
    hour12: false,
  });

  const formatted = formatter.format(d);
  return includeSuffix ? `${formatted} IST` : formatted;
}

/**
 * Formats a timestamp into standard IST date-only display:
 * Example: "12 Nov 2026"
 */
export function formatIstDate(
  value: string | number | Date | null | undefined,
  options: FormatDateOptions = {}
): string {
  const d = parseDate(value);
  if (!d) {
    return options.fallback ?? '—';
  }

  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return formatter.format(d);
}

/**
 * Formats a timestamp into standard IST time-only display:
 * Example: "10:28:39 IST" or "10:28:39" (if includeSuffix: false)
 */
export function formatIstTime(
  value: string | number | Date | null | undefined,
  options: FormatTimeOptions = {}
): string {
  const d = parseDate(value);
  if (!d) {
    return options.fallback ?? '—';
  }

  const includeSeconds = options.includeSeconds ?? true;
  const includeSuffix = options.includeSuffix ?? true;

  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: includeSeconds ? '2-digit' : undefined,
    hour12: false,
  });

  const formatted = formatter.format(d);
  return includeSuffix ? `${formatted} IST` : formatted;
}

/**
 * Formats the current or given time for the top header SOC dashboard clock.
 * Example: "12 Nov 2026, 10:28:39 IST"
 */
export function formatIstClock(value: string | number | Date | null | undefined = new Date()): string {
  return formatIstDateTime(value, { includeSeconds: true, includeSuffix: true, fallback: '—' });
}

/**
 * Calculates human-readable relative time (e.g., "just now", "5m ago", "2h ago", "3d ago")
 * based on the absolute timestamp difference in milliseconds.
 * Elapsed duration is invariant to timezone, ensuring accurate relative time representation.
 */
export function formatRelativeTime(
  value: string | number | Date | null | undefined,
  now: Date = new Date()
): string {
  const d = parseDate(value);
  if (!d) {
    return '—';
  }

  const diffMs = now.getTime() - d.getTime();
  if (diffMs < 0 && Math.abs(diffMs) < 5000) {
    return 'just now';
  }
  if (diffMs < 60000) {
    return 'just now';
  }

  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHours = Math.floor(diffMin / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMin < 60) {
    return `${diffMin}m ago`;
  }
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }
  if (diffDays < 30) {
    return `${diffDays}d ago`;
  }

  return formatIstDate(d);
}
