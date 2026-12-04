import type { Alert, AlertSeverity, AlertStatus } from '../types';
import { formatIstDateTime, parseDate } from './dateUtils';

export type AlertTemplateId =
  | 'repeated_failed_logins'
  | 'login_after_failures'
  | 'unknown_or_unsupported';

export interface AlertRemediationStep {
  step: number;
  title: string;
  detail: string;
}

export interface AlertPreventionTip {
  title: string;
  detail: string;
}

export interface ExtractedAlertEvidence {
  alertId: string;
  ruleId: string;
  title: string;
  description: string | null;
  severity: AlertSeverity | string;
  status: AlertStatus | string;
  sourceIp: string | null;
  affectedUsernames: string[];
  successfulUsername: string | null;
  successfulEventId: string | null;
  successfulTimestamp: string | null;
  successfulTimestampIst: string | null;
  successfulTimestampUtc: string | null;
  failedCount: number | null;
  precedingFailedCount: number | null;
  threshold: number | null;
  windowSeconds: number | null;
  windowDurationLabel: string | null;
  windowStart: string | null;
  windowStartIst: string | null;
  windowStartUtc: string | null;
  windowEnd: string | null;
  windowEndIst: string | null;
  windowEndUtc: string | null;
  relatedEventIds: string[];
  supportingEventIds: string[];
  precedingFailedEventIds: string[];
  createdAt: string | null;
  createdAtIst: string;
  createdAtUtc: string;
  fingerprint: string | null;
  evidence: Record<string, unknown>;
  hasEvidence: boolean;
}

export interface AlertExplanation {
  templateId: AlertTemplateId;
  templateLabel: string;
  isFallback: boolean;
  plainTitle: string;
  whatHappened: string[];
  whyItMatters: {
    summary: string;
    contextNote?: string;
  };
  recommendedAction: {
    disclaimer: string;
    steps: AlertRemediationStep[];
  };
  prevention: AlertPreventionTip[];
  missingEvidenceFields: string[];
  evidenceNotes: string[];
  extractedEvidence: ExtractedAlertEvidence;
}

function readString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const str = readString(item);
    if (str && !seen.has(str)) {
      seen.add(str);
      out.push(str);
    }
  }
  return out;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatUtc(value: string | null): string | null {
  const parsed = parseDate(value);
  if (!parsed) return null;
  return parsed.toUTCString().replace('GMT', 'UTC');
}

function formatIst(value: string | null): string | null {
  const parsed = parseDate(value);
  if (!parsed) return null;
  return formatIstDateTime(parsed);
}

function formatWindowDuration(seconds: number | null): string | null {
  if (seconds === null || seconds < 0) return null;
  if (seconds < 60) {
    return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  }
  if (seconds % 60 === 0) {
    const mins = seconds / 60;
    return `${mins} ${mins === 1 ? 'minute' : 'minutes'} (${seconds}s)`;
  }
  return `${seconds} seconds`;
}

function formatListSample(items: string[], max = 6): string {
  if (items.length === 0) return '';
  if (items.length <= max) return items.join(', ');
  return `${items.slice(0, max).join(', ')}, and ${items.length - max} more`;
}

export function extractAlertEvidence(alert: Alert): ExtractedAlertEvidence {
  const evidence = isPlainRecord(alert.evidence) ? alert.evidence : {};
  const ruleId = readString(alert.rule_id) ?? readString(evidence.rule_id) ?? 'UNKNOWN';
  const sourceIp = readString(evidence.source_ip);

  const targetedUsernames = readStringArray(evidence.targeted_usernames);
  const targetedFailedUsernames = readStringArray(evidence.targeted_failed_usernames);
  const affectedUsersList = readStringArray(evidence.affected_usernames);
  const successfulUsername = readString(evidence.successful_username);

  const usernameSet = new Set<string>();
  const affectedUsernames: string[] = [];
  for (const name of [
    ...targetedUsernames,
    ...targetedFailedUsernames,
    ...affectedUsersList,
    ...(successfulUsername ? [successfulUsername] : []),
  ]) {
    if (!usernameSet.has(name)) {
      usernameSet.add(name);
      affectedUsernames.push(name);
    }
  }

  const failedAttemptsCount = readNumber(evidence.failed_attempts_count);
  const precedingFailedCount = readNumber(evidence.preceding_failed_count);
  const failedCount = failedAttemptsCount ?? precedingFailedCount;
  const threshold = readNumber(evidence.threshold);
  const windowSeconds = readNumber(evidence.window_seconds);

  const windowStart = readString(evidence.window_start);
  const windowEnd = readString(evidence.window_end);
  const successfulTimestamp = readString(evidence.successful_timestamp);
  const successfulEventId = readString(evidence.successful_event_id);

  const supportingEventIds = readStringArray(evidence.supporting_event_ids);
  const precedingFailedEventIds = readStringArray(evidence.preceding_failed_event_ids);
  const directRelatedIds = readStringArray(alert.related_event_ids);

  const relatedSet = new Set<string>();
  const relatedEventIds: string[] = [];
  for (const id of [
    ...directRelatedIds,
    ...supportingEventIds,
    ...precedingFailedEventIds,
    ...(successfulEventId ? [successfulEventId] : []),
  ]) {
    if (!relatedSet.has(id)) {
      relatedSet.add(id);
      relatedEventIds.push(id);
    }
  }

  const createdAt = readString(alert.created_at);

  return {
    alertId: alert.id,
    ruleId,
    title: readString(alert.title) ?? `Alert ${alert.id}`,
    description: readString(alert.description),
    severity: alert.severity,
    status: alert.status,
    sourceIp,
    affectedUsernames,
    successfulUsername,
    successfulEventId,
    successfulTimestamp,
    successfulTimestampIst: formatIst(successfulTimestamp),
    successfulTimestampUtc: formatUtc(successfulTimestamp),
    failedCount,
    precedingFailedCount,
    threshold,
    windowSeconds,
    windowDurationLabel: formatWindowDuration(windowSeconds),
    windowStart,
    windowStartIst: formatIst(windowStart),
    windowStartUtc: formatUtc(windowStart),
    windowEnd,
    windowEndIst: formatIst(windowEnd),
    windowEndUtc: formatUtc(windowEnd),
    relatedEventIds,
    supportingEventIds,
    precedingFailedEventIds,
    createdAt,
    createdAtIst: formatIst(createdAt) ?? 'Timestamp not recorded',
    createdAtUtc: formatUtc(createdAt) ?? '—',
    fingerprint: readString(alert.fingerprint),
    evidence,
    hasEvidence: Object.keys(evidence).length > 0,
  };
}

function buildRepeatedFailedLoginsExplanation(
  ev: ExtractedAlertEvidence
): AlertExplanation {
  const missingEvidenceFields: string[] = [];
  const evidenceNotes: string[] = [];

  if (!ev.sourceIp) missingEvidenceFields.push('source_ip');
  if (ev.failedCount === null) missingEvidenceFields.push('failed_attempts_count');
  if (ev.windowSeconds === null) missingEvidenceFields.push('window_seconds');
  if (ev.affectedUsernames.length === 0) missingEvidenceFields.push('targeted_usernames');

  const sourcePhrase = ev.sourceIp
    ? `from source IP address ${ev.sourceIp}`
    : 'from an unspecified source IP address (source IP not recorded in alert evidence)';
  const countPhrase =
    ev.failedCount !== null
      ? `${ev.failedCount} failed authentication attempt${ev.failedCount === 1 ? '' : 's'}`
      : 'multiple failed authentication attempts (exact count not recorded in alert evidence)';
  const windowPhrase = ev.windowDurationLabel
    ? `within a ${ev.windowDurationLabel} detection window`
    : 'within the rule evaluation window';

  const whatHappened: string[] = [
    `Detection rule ${ev.ruleId} recorded ${countPhrase} ${sourcePhrase} ${windowPhrase}.`,
  ];

  if (ev.threshold !== null) {
    whatHappened.push(
      ev.failedCount !== null
        ? `This activity met or exceeded the configured alert threshold of ${ev.threshold} failures.`
        : `The rule is configured to trigger when at least ${ev.threshold} failures occur in the evaluation window.`
    );
  }

  if (ev.affectedUsernames.length > 0) {
    whatHappened.push(
      `Targeted account${ev.affectedUsernames.length === 1 ? '' : 's'} recorded in the alert evidence: ${formatListSample(ev.affectedUsernames)}.`
    );
  } else {
    whatHappened.push(
      'Targeted account names were not included in the structured evidence payload.'
    );
  }

  if (ev.windowStartIst && ev.windowEndIst) {
    whatHappened.push(
      `Observed window: ${ev.windowStartIst} IST through ${ev.windowEndIst} IST.`
    );
  } else {
    whatHappened.push(`Alert generated at ${ev.createdAtIst} IST.`);
  }

  if (!ev.hasEvidence) {
    evidenceNotes.push(
      'Structured evidence fields were not present on this alert record; summary reflects top-level alert attributes only.'
    );
  }
  if (!ev.sourceIp) {
    evidenceNotes.push('Source IP was not recorded in the structured evidence payload.');
  }
  if (ev.relatedEventIds.length === 0) {
    evidenceNotes.push('No supporting event IDs were linked to this alert record.');
  } else {
    evidenceNotes.push(
      `${ev.relatedEventIds.length} supporting security event${ev.relatedEventIds.length === 1 ? ' is' : 's are'} linked for direct log inspection.`
    );
  }

  return {
    templateId: 'repeated_failed_logins',
    templateLabel: 'Repeated Failed Logins (NG-AUTH-001)',
    isFallback: false,
    plainTitle: ev.sourceIp
      ? `Repeated failed login attempts from ${ev.sourceIp}`
      : 'Repeated failed login attempts triggered rule threshold',
    whatHappened,
    whyItMatters: {
      summary:
        'A burst of failed logins from a single IP address can indicate automated password guessing, credential stuffing, or a misconfigured service retrying expired credentials.',
      contextNote:
        'No successful sign-in is claimed by this rule alone; check correlated events or follow-on alerts to confirm whether any attempt succeeded.',
    },
    recommendedAction: {
      disclaimer:
        'Verify whether this traffic belongs to an authorized user, script, or administrative host before applying network blocks.',
      steps: [
        {
          step: 1,
          title: 'Inspect correlated failure events',
          detail:
            ev.relatedEventIds.length > 0
              ? `Review the ${ev.relatedEventIds.length} linked event ID(s) in Security Events to confirm the target host, authentication service, and raw failure reasons.`
              : 'Filter Security Events around the alert timestamp to inspect the underlying authentication failure records.',
        },
        {
          step: 2,
          title: 'Verify source IP and targeted accounts',
          detail:
            ev.sourceIp
              ? `Check whether ${ev.sourceIp} belongs to a known campus workstation, VPN endpoint, automated service, or an unexpected external network${ev.affectedUsernames.length > 0 ? ` targeting ${formatListSample(ev.affectedUsernames)}` : ''}.`
              : 'Identify the originating host or service account from underlying log records and confirm with the account owner if recognized.',
        },
        {
          step: 3,
          title: 'Confirm no subsequent successful login occurred',
          detail:
            'Search Alerts and Security Events for any successful login from the same source IP or affecting the same usernames after the failed burst.',
        },
        {
          step: 4,
          title: 'Apply containment if traffic is unauthorized',
          detail:
            'If the source is unrecognized or unauthorized, rate-limit or block the source IP at the host firewall or edge proxy, reset exposed credentials, and escalate this alert to an incident.',
        },
      ],
    },
    prevention: [
      {
        title: 'Restrict exposed authentication services',
        detail:
          'Limit SSH and administrative portals to trusted subnets or VPN ranges using firewall allowlists.',
      },
      {
        title: 'Enforce key-based authentication and MFA',
        detail:
          'Disable password-based SSH logins where possible and enforce multi-factor authentication on interactive accounts.',
      },
      {
        title: 'Use automatic lockout or fail2ban rate limiting',
        detail:
          'Automatically throttle repeated failures from a single IP address to slow automated credential guessing.',
      },
    ],
    missingEvidenceFields,
    evidenceNotes,
    extractedEvidence: ev,
  };
}

function buildLoginAfterFailuresExplanation(
  ev: ExtractedAlertEvidence
): AlertExplanation {
  const missingEvidenceFields: string[] = [];
  const evidenceNotes: string[] = [];

  if (!ev.sourceIp) missingEvidenceFields.push('source_ip');
  if (!ev.successfulUsername) missingEvidenceFields.push('successful_username');
  if (ev.precedingFailedCount === null) missingEvidenceFields.push('preceding_failed_count');
  if (ev.windowSeconds === null) missingEvidenceFields.push('window_seconds');

  const sourcePhrase = ev.sourceIp
    ? `from source IP address ${ev.sourceIp}`
    : 'from an unspecified source IP address (source IP not recorded in alert evidence)';
  const userPhrase = ev.successfulUsername
    ? `for account "${ev.successfulUsername}"`
    : 'for an unspecified account (username not recorded in alert evidence)';
  const priorFailurePhrase =
    ev.precedingFailedCount !== null
      ? `${ev.precedingFailedCount} preceding failed login attempt${ev.precedingFailedCount === 1 ? '' : 's'}`
      : 'preceding failed login attempts';
  const windowPhrase = ev.windowDurationLabel
    ? `within a ${ev.windowDurationLabel} lookback window`
    : 'within the rule lookback window';

  const whatHappened: string[] = [
    `Detection rule ${ev.ruleId} observed a successful login ${userPhrase} ${sourcePhrase} immediately following ${priorFailurePhrase} ${windowPhrase}.`,
  ];

  if (ev.threshold !== null) {
    whatHappened.push(
      `The rule requires at least ${ev.threshold} preceding failure${ev.threshold === 1 ? '' : 's'} from the same source IP before triggering on a success.`
    );
  }

  if (ev.affectedUsernames.length > 0) {
    whatHappened.push(
      `Usernames present across the correlated failures and success event: ${formatListSample(ev.affectedUsernames)}.`
    );
  }

  if (ev.successfulTimestampIst) {
    whatHappened.push(`Successful login recorded at ${ev.successfulTimestampIst} IST.`);
  } else {
    whatHappened.push(`Alert generated at ${ev.createdAtIst} IST.`);
  }

  if (!ev.hasEvidence) {
    evidenceNotes.push(
      'Structured evidence fields were not present on this alert record; summary reflects top-level alert attributes only.'
    );
  }
  if (!ev.sourceIp) {
    evidenceNotes.push('Source IP was not recorded in the structured evidence payload.');
  }
  if (!ev.successfulEventId) {
    evidenceNotes.push('The successful login event ID was not separately identified in alert evidence.');
  }

  return {
    templateId: 'login_after_failures',
    templateLabel: 'Login After Repeated Failures (NG-AUTH-002)',
    isFallback: false,
    plainTitle: ev.successfulUsername
      ? `Successful login for "${ev.successfulUsername}" after repeated failures${ev.sourceIp ? ` from ${ev.sourceIp}` : ''}`
      : 'Successful login immediately followed repeated authentication failures',
    whatHappened,
    whyItMatters: {
      summary:
        'A successful authentication following repeated failed attempts from the same IP address is a higher-priority signal that credentials may have been guessed or recovered after brute-force attempts.',
      contextNote:
        'Legitimate users occasionally mistype passwords multiple times before succeeding; confirm directly with the account owner or session logs before concluding unauthorized access.',
    },
    recommendedAction: {
      disclaimer:
        'Treat this alert as higher priority than failed attempts alone, and verify the resulting session before concluding compromise.',
      steps: [
        {
          step: 1,
          title: 'Inspect the successful login and preceding failure events',
          detail:
            ev.successfulEventId
              ? `Inspect successful event ${ev.successfulEventId} alongside the ${ev.precedingFailedEventIds.length} preceding failure event(s) to check target host, service, and timestamps.`
              : 'Review all linked events in Security Events to inspect the successful login record and preceding failed attempts.',
        },
        {
          step: 2,
          title: 'Verify legitimacy with the account owner',
          detail:
            ev.successfulUsername
              ? `Confirm whether "${ev.successfulUsername}" intentionally signed in from ${ev.sourceIp ?? 'the recorded host'} after mistyping credentials.`
              : 'Confirm with the expected user or system administrator whether this login sequence matches authorized access.',
        },
        {
          step: 3,
          title: 'Audit post-login host and session activity',
          detail:
            'Review Security Events for privilege escalation (`sudo`), session openings, SSH changes, or configuration edits following the successful login timestamp.',
        },
        {
          step: 4,
          title: 'Revoke sessions and rotate credentials if unverified',
          detail:
            'If unauthorized access cannot be ruled out, terminate active sessions, rotate credentials or SSH keys immediately, block the source IP if external, and escalate to an incident.',
        },
      ],
    },
    prevention: [
      {
        title: 'Require MFA on interactive logins',
        detail:
          'Multi-factor authentication prevents successful sign-in even if an attacker guesses or steals a valid password.',
      },
      {
        title: 'Enforce progressive delays or account lockouts',
        detail:
          'Slow down repeated authentication attempts before an attacker can complete a successful guess.',
      },
      {
        title: 'Alert on unfamiliar login sources',
        detail:
          'Combine IP allowlists or VPN access controls with monitoring for logins outside normal administrative hours or networks.',
      },
    ],
    missingEvidenceFields,
    evidenceNotes,
    extractedEvidence: ev,
  };
}

function buildFallbackAlertExplanation(ev: ExtractedAlertEvidence): AlertExplanation {
  const missingEvidenceFields: string[] = [];
  const evidenceNotes: string[] = [];

  if (!ev.hasEvidence) missingEvidenceFields.push('evidence');
  if (!ev.sourceIp) missingEvidenceFields.push('source_ip');

  const whatHappened: string[] = [
    `Rule ${ev.ruleId} generated alert "${ev.title}" with ${String(ev.severity).toUpperCase()} severity and status "${ev.status}".`,
  ];

  if (ev.description) {
    whatHappened.push(`Recorded rule description: ${ev.description}`);
  }

  const evidenceHighlights: string[] = [];
  if (ev.sourceIp) evidenceHighlights.push(`source IP ${ev.sourceIp}`);
  if (ev.affectedUsernames.length > 0) {
    evidenceHighlights.push(`account(s) ${formatListSample(ev.affectedUsernames)}`);
  }
  if (ev.failedCount !== null) evidenceHighlights.push(`failure count ${ev.failedCount}`);
  if (ev.threshold !== null) evidenceHighlights.push(`threshold ${ev.threshold}`);
  if (ev.windowDurationLabel) evidenceHighlights.push(`window ${ev.windowDurationLabel}`);

  if (evidenceHighlights.length > 0) {
    whatHappened.push(`Recorded evidence parameters: ${evidenceHighlights.join('; ')}.`);
  } else {
    whatHappened.push(
      'Detailed rule-specific parameters were not recognized or were incomplete in this alert payload.'
    );
  }

  whatHappened.push(
    `Alert timestamp: ${ev.createdAtIst} IST (${ev.relatedEventIds.length} correlated event${ev.relatedEventIds.length === 1 ? '' : 's'} linked).`
  );

  evidenceNotes.push(
    `No specialized explanation template is registered for rule ID "${ev.ruleId}". Summary is derived strictly from recorded alert metadata without guessing missing context.`
  );

  return {
    templateId: 'unknown_or_unsupported',
    templateLabel: `Recorded Alert Metadata (${ev.ruleId})`,
    isFallback: true,
    plainTitle: ev.title,
    whatHappened,
    whyItMatters: {
      summary:
        'A detection rule matched stored telemetry in EduSec. Because this rule ID does not have a dedicated explanation template or complete structured evidence, review the Technical Details view and linked events before concluding severity or intent.',
      contextNote:
        'Only recorded evidence fields are surfaced here; missing attributes are omitted rather than inferred.',
    },
    recommendedAction: {
      disclaimer:
        'Confirm rule logic and underlying events in Technical Details before taking containment actions.',
      steps: [
        {
          step: 1,
          title: 'Review structured evidence JSON',
          detail:
            'Switch to Technical Details to inspect every recorded evidence field, detection window, and SHA-256 fingerprint.',
        },
        {
          step: 2,
          title: 'Inspect correlated security events',
          detail:
            ev.relatedEventIds.length > 0
              ? `Check the ${ev.relatedEventIds.length} linked event ID(s) in Security Events to inspect raw messages and affected hosts.`
              : 'Filter Security Events around the alert timestamp to find related telemetry on the affected host or account.',
        },
        {
          step: 3,
          title: 'Escalate if confirmed suspicious',
          detail:
            'If investigation indicates unauthorized activity, escalate the alert to an incident to track containment and analyst notes.',
        },
      ],
    },
    prevention: [
      {
        title: 'Document rule thresholds and owners',
        detail:
          'Maintain clear runbooks for custom or new detection rules so responders know expected baselines and legitimate exceptions.',
      },
      {
        title: 'Preserve complete collector metadata',
        detail:
          'Ensure upstream event ingestion retains source IP, username, and asset identifiers for accurate triage.',
      },
    ],
    missingEvidenceFields,
    evidenceNotes,
    extractedEvidence: ev,
  };
}

/**
 * Deterministically maps an Alert record into a plain-language analyst explanation
 * plus complete normalized evidence, strictly grounded in recorded fields.
 */
export function buildAlertExplanation(alert: Alert): AlertExplanation {
  const ev = extractAlertEvidence(alert);
  const normalizedRule = ev.ruleId.trim().toUpperCase();

  if (normalizedRule === 'NG-AUTH-001') {
    return buildRepeatedFailedLoginsExplanation(ev);
  }
  if (normalizedRule === 'NG-AUTH-002') {
    return buildLoginAfterFailuresExplanation(ev);
  }

  return buildFallbackAlertExplanation(ev);
}
