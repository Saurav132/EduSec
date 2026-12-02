import type {
  Alert,
  AlertSeverity,
  Incident,
  SecurityEvent,
} from '../types';
import { formatIstDateTime } from './dateUtils';

export type SupportedRuleId = 'NG-AUTH-001' | 'NG-AUTH-002';

export type FallbackReason =
  | 'no_linked_alerts'
  | 'alerts_unavailable'
  | 'unsupported_rule'
  | 'insufficient_evidence';

export interface EvidenceRequirements {
  requiredFields: string[];
  minimumEventCount: number;
  description: string;
}

export interface RemediationStep {
  step: number;
  title: string;
  detail: string;
}

export interface PreventionTip {
  title: string;
  detail: string;
}

export interface IncidentExplanationTemplate {
  ruleId: SupportedRuleId;
  ruleName: string;
  plainTitle: string;
  evidenceRequirements: EvidenceRequirements;
  buildSummary: (evidence: ExtractedIncidentEvidence) => string[];
  potentialImpact: {
    overview: string;
    distinctionNote: string;
    implications: string[];
  };
  recommendedRemediation: {
    automationDisclaimer: string;
    immediateActions: RemediationStep[];
    furtherInvestigation: RemediationStep[];
  };
  preventionGuidance: PreventionTip[];
}

export interface TimestampFact {
  label: string;
  iso: string;
  istFormatted: string;
}

export interface DetectionRuleSummary {
  ruleId: string;
  ruleName: string;
  severity: AlertSeverity;
  alertId: string;
  alertTitle: string;
  createdAt: string;
}

export interface ExtractedIncidentEvidence {
  sourceIps: string[];
  usernames: string[];
  successfulUsernames: string[];
  targetedUsernames: string[];
  hostnames: string[];
  detectionRules: DetectionRuleSummary[];
  alertSeverities: AlertSeverity[];
  eventTimestamps: TimestampFact[];
  failedAttemptsCount: number | null;
  precedingFailedCount: number | null;
  windowSeconds: number | null;
  correlatedEventIds: string[];
  linkedAlertIdsCount: number;
  loadedAlertsCount: number;
}

export interface IncidentExplanationSuccess {
  status: 'supported';
  ruleId: SupportedRuleId;
  ruleName: string;
  plainTitle: string;
  whatHappened: string[];
  whyItMatters: {
    overview: string;
    distinctionNote: string;
    implications: string[];
  };
  recommendedActions: {
    automationDisclaimer: string;
    immediateActions: RemediationStep[];
    furtherInvestigation: RemediationStep[];
  };
  preventionTips: PreventionTip[];
  evidenceRequirements: EvidenceRequirements;
  extractedEvidence: ExtractedIncidentEvidence;
  additionalRuleIds: string[];
}

export interface IncidentExplanationFallback {
  status: 'fallback';
  fallbackReason: FallbackReason;
  headline: string;
  message: string;
  guidance: string[];
  unsupportedRuleIds: string[];
  missingEvidenceFields: string[];
  unavailableAlertIds: string[];
  extractedEvidence: ExtractedIncidentEvidence;
}

export type IncidentExplanationResult =
  | IncidentExplanationSuccess
  | IncidentExplanationFallback;

const RULE_PRIORITY: SupportedRuleId[] = ['NG-AUTH-002', 'NG-AUTH-001'];

const KNOWN_RULE_NAMES: Record<string, string> = {
  'NG-AUTH-001': 'Repeated Failed Login Attempts',
  'NG-AUTH-002': 'Successful Login After Repeated Failures',
};

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readPositiveNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return null;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const results: string[] = [];
  for (const item of value) {
    const s = readNonEmptyString(item);
    if (s) results.push(s);
  }
  return results;
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const trimmed = v.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function formatDurationPlain(seconds: number | null): string | null {
  if (seconds === null || seconds <= 0) return null;
  if (seconds % 60 === 0 && seconds >= 60) {
    const mins = seconds / 60;
    return mins === 1 ? '1 minute' : `${mins} minutes`;
  }
  return `${seconds} seconds`;
}

function formatListPlain(items: string[], maxItems = 4): string {
  if (items.length === 0) return '';
  const shown = items.slice(0, maxItems).map((item) => `"${item}"`);
  const remaining = items.length - shown.length;
  if (remaining > 0) {
    return `${shown.join(', ')}, and ${remaining} more`;
  }
  if (shown.length === 1) return shown[0];
  if (shown.length === 2) return `${shown[0]} and ${shown[1]}`;
  return `${shown.slice(0, -1).join(', ')}, and ${shown[shown.length - 1]}`;
}

export function extractIncidentEvidence(
  incident: Incident,
  alerts: Alert[],
  events: SecurityEvent[] = []
): ExtractedIncidentEvidence {
  const sourceIps: string[] = [];
  const usernames: string[] = [];
  const successfulUsernames: string[] = [];
  const targetedUsernames: string[] = [];
  const hostnames: string[] = [];
  const detectionRules: DetectionRuleSummary[] = [];
  const alertSeverities: AlertSeverity[] = [];
  const eventTimestamps: TimestampFact[] = [];
  const seenTimestampKeys = new Set<string>();
  const correlatedEventIdsSet = new Set<string>();

  let failedAttemptsCount: number | null = null;
  let precedingFailedCount: number | null = null;
  let windowSeconds: number | null = null;

  const addTimestamp = (label: string, rawIso: unknown) => {
    const iso = readNonEmptyString(rawIso);
    if (!iso) return;
    const key = `${label}::${iso}`;
    if (seenTimestampKeys.has(key)) return;
    const formatted = formatIstDateTime(iso);
    if (formatted === '—') return;
    seenTimestampKeys.add(key);
    eventTimestamps.push({ label, iso, istFormatted: formatted });
  };

  for (const alert of alerts) {
    const ev = alert.evidence || {};
    const ruleId = readNonEmptyString(alert.rule_id) || 'UNKNOWN';
    const ruleName = KNOWN_RULE_NAMES[ruleId] || alert.title;

    detectionRules.push({
      ruleId,
      ruleName,
      severity: alert.severity,
      alertId: alert.id,
      alertTitle: alert.title,
      createdAt: alert.created_at,
    });

    if (!alertSeverities.includes(alert.severity)) {
      alertSeverities.push(alert.severity);
    }

    const ip = readNonEmptyString(ev.source_ip);
    if (ip) sourceIps.push(ip);

    const succUser = readNonEmptyString(ev.successful_username);
    if (succUser) {
      successfulUsernames.push(succUser);
      usernames.push(succUser);
    }

    const targeted = [
      ...readStringArray(ev.targeted_usernames),
      ...readStringArray(ev.targeted_failed_usernames),
    ];
    for (const u of targeted) {
      targetedUsernames.push(u);
      usernames.push(u);
    }

    const failedCount = readPositiveNumber(ev.failed_attempts_count);
    if (failedCount !== null) {
      failedAttemptsCount =
        failedAttemptsCount === null ? failedCount : Math.max(failedAttemptsCount, failedCount);
    }

    const precedingCount = readPositiveNumber(ev.preceding_failed_count);
    if (precedingCount !== null) {
      precedingFailedCount =
        precedingFailedCount === null
          ? precedingCount
          : Math.max(precedingFailedCount, precedingCount);
    }

    const winSec = readPositiveNumber(ev.window_seconds);
    if (winSec !== null && windowSeconds === null) {
      windowSeconds = winSec;
    }

    addTimestamp('Detection Window Start', ev.window_start);
    addTimestamp('Detection Window End', ev.window_end);
    addTimestamp('Successful Login Event', ev.successful_timestamp);
    addTimestamp(`Alert Created (${ruleId})`, alert.created_at);

    for (const eid of alert.related_event_ids || []) {
      const cleanId = readNonEmptyString(eid);
      if (cleanId) correlatedEventIdsSet.add(cleanId);
    }
    for (const eid of readStringArray(ev.supporting_event_ids)) {
      correlatedEventIdsSet.add(eid);
    }
    for (const eid of readStringArray(ev.preceding_failed_event_ids)) {
      correlatedEventIdsSet.add(eid);
    }
    const succEvId = readNonEmptyString(ev.successful_event_id);
    if (succEvId) correlatedEventIdsSet.add(succEvId);
  }

  for (const event of events) {
    if (event.id) correlatedEventIdsSet.add(event.id);
    const ip = readNonEmptyString(event.source_ip);
    if (ip) sourceIps.push(ip);

    const user = readNonEmptyString(event.username);
    if (user) usernames.push(user);

    const asset = readNonEmptyString(event.asset_id);
    if (asset) hostnames.push(asset);

    addTimestamp(`Event (${event.event_type} - ${event.outcome})`, event.timestamp);
  }

  return {
    sourceIps: uniqueStrings(sourceIps),
    usernames: uniqueStrings(usernames),
    successfulUsernames: uniqueStrings(successfulUsernames),
    targetedUsernames: uniqueStrings(targetedUsernames),
    hostnames: uniqueStrings(hostnames),
    detectionRules,
    alertSeverities,
    eventTimestamps,
    failedAttemptsCount,
    precedingFailedCount,
    windowSeconds,
    correlatedEventIds: Array.from(correlatedEventIdsSet),
    linkedAlertIdsCount: incident.alert_ids.length,
    loadedAlertsCount: alerts.length,
  };
}

export const INCIDENT_EXPLANATION_TEMPLATES: Record<SupportedRuleId, IncidentExplanationTemplate> = {
  'NG-AUTH-001': {
    ruleId: 'NG-AUTH-001',
    ruleName: 'Repeated Failed Login Attempts',
    plainTitle: 'Repeated Failed Sign-In Attempts Detected',
    evidenceRequirements: {
      requiredFields: ['source_ip', 'failed_attempts_count'],
      minimumEventCount: 1,
      description:
        'Requires an NG-AUTH-001 alert with a source IP address and failed login attempt count (or supporting failure events).',
    },
    buildSummary: (evidence) => {
      const attemptCount =
        evidence.failedAttemptsCount ??
        (evidence.correlatedEventIds.length > 0 ? evidence.correlatedEventIds.length : null);
      const ipText =
        evidence.sourceIps.length > 0
          ? `from network address ${formatListPlain(evidence.sourceIps, 3)}`
          : 'from an identified network address';
      const durationText = formatDurationPlain(evidence.windowSeconds);
      const windowPhrase = durationText ? ` within ${durationText}` : ' in a short time period';

      const countPhrase =
        attemptCount !== null
          ? `${attemptCount} failed login attempt${attemptCount === 1 ? '' : 's'}`
          : 'multiple failed login attempts';

      const targetParts: string[] = [];
      if (evidence.usernames.length > 0) {
        targetParts.push(
          `targeting account${evidence.usernames.length > 1 ? 's' : ''} ${formatListPlain(evidence.usernames, 4)}`
        );
      }
      if (evidence.hostnames.length > 0) {
        targetParts.push(`on system ${formatListPlain(evidence.hostnames, 3)}`);
      }
      const targetSuffix = targetParts.length > 0 ? ` ${targetParts.join(' ')}` : '';

      const firstParagraph = `EduSec detected ${countPhrase} ${ipText}${windowPhrase}${targetSuffix}. Every attempt recorded in this alert was rejected because the sign-in credentials did not match.`;

      const windowStartFact = evidence.eventTimestamps.find(
        (t) => t.label === 'Detection Window Start'
      );
      const windowEndFact = evidence.eventTimestamps.find(
        (t) => t.label === 'Detection Window End'
      );

      const secondParagraph =
        windowStartFact && windowEndFact
          ? `These attempts took place between ${windowStartFact.istFormatted} and ${windowEndFact.istFormatted}. This pattern commonly happens when someone tests passwords repeatedly or when an application keeps retrying an outdated saved password.`
          : 'This pattern commonly happens when someone tests passwords repeatedly or when an application or user keeps retrying an outdated saved password.';

      return [firstParagraph, secondParagraph];
    },
    potentialImpact: {
      overview:
        'Repeated failed logins are a warning sign of possible password-guessing ("brute-force") activity. If an unauthorized person is trying passwords, they may be probing for weak or reused credentials.',
      distinctionNote:
        'Important: Suspicious activity is not a confirmed breach. Based on the recorded evidence, all login attempts in this alert failed—there is no proof in this detection that anyone gained access to an account or system.',
      implications: [
        'If guessing continues against a weak password, unauthorized access could eventually occur.',
        'Repeated failed attempts can temporarily lock out legitimate users from their accounts.',
        'In some cases, this activity is benign—for example, a user forgetting their password or an automated script using an expired credential.',
      ],
    },
    recommendedRemediation: {
      automationDisclaimer:
        'EduSec only monitors and explains security activity—it does not automatically block IP addresses, reset passwords, or disable accounts. Perform the steps below manually or coordinate with your IT administrator.',
      immediateActions: [
        {
          step: 1,
          title: 'Confirm with the account holder(s)',
          detail:
            'Contact the owner of the targeted username(s) through a trusted method and ask whether they were trying to sign in or recently updated a password on a phone, browser, or script.',
        },
        {
          step: 2,
          title: 'Verify the source network address',
          detail:
            'Check with your campus IT or network team whether the recorded source IP address belongs to an expected campus device, VPN, or an unfamiliar external network.',
        },
        {
          step: 3,
          title: 'Update weak or uncertain passwords',
          detail:
            'If the login attempts were not from the legitimate user, ask them to set a new strong, unique password and confirm two-factor authentication (MFA) is active.',
        },
      ],
      furtherInvestigation: [
        {
          step: 1,
          title: 'Check for any successful logins afterward',
          detail:
            'Review recent Security Events or Alerts to make sure the same source IP address did not succeed on a later login attempt.',
        },
        {
          step: 2,
          title: 'Check whether other accounts were targeted',
          detail:
            'Search Events for the same source IP to see if multiple accounts were tested (which points toward automated scanning rather than one user mistyping a password).',
        },
        {
          step: 3,
          title: 'Request network rate-limiting or blocking if unauthorized',
          detail:
            'If your IT/security team confirms the traffic is unauthorized and ongoing, ask them to rate-limit or block the source IP at the firewall or login gateway.',
        },
      ],
    },
    preventionGuidance: [
      {
        title: 'Turn on Multi-Factor Authentication (MFA)',
        detail:
          'MFA stops attackers even if they guess or obtain a password, because they still cannot pass the second verification step.',
      },
      {
        title: 'Use strong, unique passphrases',
        detail:
          'Avoid reusing passwords across campus portals and personal websites, and store unique passphrases in a password manager.',
      },
      {
        title: 'Enable login rate-limiting and account lockouts',
        detail:
          'Configure authentication portals and SSH/VPN gateways to slow down or temporarily pause repeated failed sign-in attempts.',
      },
      {
        title: 'Prefer SSH keys and keep service scripts updated',
        detail:
          'For Linux servers, use SSH key pairs instead of passwords where possible, and update scheduled scripts whenever service credentials expire.',
      },
    ],
  },

  'NG-AUTH-002': {
    ruleId: 'NG-AUTH-002',
    ruleName: 'Successful Login After Repeated Failures',
    plainTitle: 'Successful Sign-In After Repeated Failed Attempts',
    evidenceRequirements: {
      requiredFields: ['source_ip', 'preceding_failed_count'],
      minimumEventCount: 1,
      description:
        'Requires an NG-AUTH-002 alert with a source IP address and preceding failed attempt count leading up to a successful login.',
    },
    buildSummary: (evidence) => {
      const priorFailures = evidence.precedingFailedCount ?? evidence.failedAttemptsCount;
      const ipText =
        evidence.sourceIps.length > 0
          ? `from network address ${formatListPlain(evidence.sourceIps, 3)}`
          : 'from the same network address';
      const durationText = formatDurationPlain(evidence.windowSeconds);
      const windowPhrase = durationText ? ` within ${durationText}` : ' shortly before';

      const failPhrase =
        priorFailures !== null
          ? `${priorFailures} failed login attempt${priorFailures === 1 ? '' : 's'}`
          : 'multiple failed login attempts';

      const accountList =
        evidence.successfulUsernames.length > 0
          ? evidence.successfulUsernames
          : evidence.usernames;
      const accountPhrase =
        accountList.length > 0
          ? ` for account ${formatListPlain(accountList, 3)}`
          : '';
      const hostPhrase =
        evidence.hostnames.length > 0
          ? ` on system ${formatListPlain(evidence.hostnames, 3)}`
          : '';

      const firstParagraph = `EduSec observed ${failPhrase} ${ipText}, followed by a successful login${accountPhrase}${hostPhrase}${windowPhrase}.`;

      const successFact = evidence.eventTimestamps.find(
        (t) => t.label === 'Successful Login Event'
      );
      const secondParagraph = successFact
        ? `The successful sign-in was recorded at ${successFact.istFormatted}. Because the successful login came from the same address as the repeated failures, a human reviewer needs to confirm whether the legitimate owner finally typed the right password or someone else gained entry.`
        : 'Because the successful login came from the same address as the repeated failures, a human reviewer needs to confirm whether the legitimate owner finally typed the right password or someone else gained entry.';

      return [firstParagraph, secondParagraph];
    },
    potentialImpact: {
      overview:
        'A sign-in that succeeds immediately after several failed attempts is a high-priority warning sign. If an unauthorized party guessed the password, they could now have active access to that account.',
      distinctionNote:
        'Important: This pattern indicates potential unauthorized access, not a confirmed compromise on its own. A legitimate user mistyping their password several times—or multiple campus users sharing a NAT/proxy IP address—can produce the exact same sequence.',
      implications: [
        'If the successful login was unauthorized, the actor may be able to read sensitive data, change settings, or move to connected systems.',
        'If it was a legitimate user recovering from typos, no breach occurred—confirmation from the account owner settles this quickly.',
      ],
    },
    recommendedRemediation: {
      automationDisclaimer:
        'EduSec only detects and explains this sequence—it does not automatically sign users out, reset passwords, or block network addresses. Please take the actions below manually with your IT/security team.',
      immediateActions: [
        {
          step: 1,
          title: 'Verify directly with the account owner',
          detail:
            'Reach out to the account owner via phone or in person (not via the potentially affected account) to confirm whether they successfully logged in around the recorded time.',
        },
        {
          step: 2,
          title: 'If unconfirmed or unauthorized, reset credentials and revoke sessions',
          detail:
            'Have the user or an IT administrator change the password immediately, sign out all active sessions/tokens, and check MFA devices for any unfamiliar entries.',
        },
        {
          step: 3,
          title: 'Escalate and update incident status',
          detail:
            'If the sign-in was unauthorized, mark this incident as Investigating or Contained and notify your campus security lead with the source IP and timestamp.',
        },
      ],
      furtherInvestigation: [
        {
          step: 1,
          title: 'Inspect activity after the successful login',
          detail:
            'Check Security Events and host audit logs immediately after the successful login timestamp for unusual commands (such as sudo usage), privilege changes, or new sessions.',
        },
        {
          step: 2,
          title: 'Evaluate the source IP address',
          detail:
            'Confirm whether the source IP belongs to a trusted campus/VPN subnet or an unexpected external location.',
        },
        {
          step: 3,
          title: 'Look for related activity across other accounts',
          detail:
            'Check whether the same source IP triggered failed login alerts on other accounts around the same time.',
        },
      ],
    },
    preventionGuidance: [
      {
        title: 'Require Multi-Factor Authentication (MFA)',
        detail:
          'Requiring MFA—especially for administrator, VPN, and SSH accounts—prevents guessed passwords from resulting in a successful login.',
      },
      {
        title: 'Enforce temporary lockouts or delays after failures',
        detail:
          'Adding progressive delays or temporary account lockouts after 3–5 wrong attempts prevents rapid trial-and-error guessing.',
      },
      {
        title: 'Eliminate weak or shared passwords',
        detail:
          'Ensure privileged and student/staff accounts use unique, complex passwords and rotate any shared or default credentials.',
      },
      {
        title: 'Monitor privileged sign-ins promptly',
        detail:
          'Enable login notifications and short session lifetimes for administrative accounts so unexpected sign-ins are caught quickly.',
      },
    ],
  },
};

function validateEvidenceForRule(
  ruleId: SupportedRuleId,
  alertsForRule: Alert[],
  extracted: ExtractedIncidentEvidence
): string[] {
  const missing: string[] = [];
  const hasIp =
    extracted.sourceIps.length > 0 ||
    alertsForRule.some((a) => readNonEmptyString(a.evidence?.source_ip) !== null);

  if (!hasIp) {
    missing.push('source_ip');
  }

  if (ruleId === 'NG-AUTH-001') {
    const hasCount =
      extracted.failedAttemptsCount !== null ||
      extracted.correlatedEventIds.length > 0;
    if (!hasCount) {
      missing.push('failed_attempts_count');
    }
  } else if (ruleId === 'NG-AUTH-002') {
    const hasPrecedingCount =
      extracted.precedingFailedCount !== null ||
      extracted.correlatedEventIds.length > 0;
    if (!hasPrecedingCount) {
      missing.push('preceding_failed_count');
    }
  }

  return missing;
}

export interface BuildIncidentExplanationOptions {
  unavailableAlertIds?: string[];
}

/**
 * Deterministically builds a plain-language explanation and technical evidence summary
 * from an incident, its loaded linked alerts, and any loaded supporting events.
 *
 * Returns an honest fallback when the incident has no linked alerts, alerts are
 * unavailable, the detection rule is unsupported, or required evidence is missing.
 */
export function buildIncidentExplanation(
  incident: Incident,
  alerts: Alert[],
  events: SecurityEvent[] = [],
  options: BuildIncidentExplanationOptions = {}
): IncidentExplanationResult {
  const unavailableAlertIds = options.unavailableAlertIds || [];
  const extractedEvidence = extractIncidentEvidence(incident, alerts, events);

  // 1. No alerts linked to incident
  if (incident.alert_ids.length === 0 && alerts.length === 0) {
    return {
      status: 'fallback',
      fallbackReason: 'no_linked_alerts',
      headline: 'No Linked Detection Alerts Available',
      message:
        'This incident does not currently have any linked security alerts. Without a detection rule match and supporting alert evidence, EduSec cannot generate a specific automated explanation without guessing.',
      guidance: [
        'Review the Incident Overview description and any Analyst Notes recorded by your team.',
        'If this case corresponds to an existing alert, link the alert(s) to this incident or inspect the Security Events tab.',
        'Switch to Technical Details to view the incident timeline and any recorded metadata.',
      ],
      unsupportedRuleIds: [],
      missingEvidenceFields: [],
      unavailableAlertIds,
      extractedEvidence,
    };
  }

  // 2. Linked alert IDs exist, but none could be loaded from backend
  if (alerts.length === 0 && unavailableAlertIds.length > 0) {
    return {
      status: 'fallback',
      fallbackReason: 'alerts_unavailable',
      headline: 'Linked Alert Evidence Could Not Be Loaded',
      message:
        'This incident references linked alert ID(s), but their detailed records could not be retrieved from the backend. EduSec will not invent an explanation without inspecting the actual detection evidence.',
      guidance: [
        'Verify that the EduSec backend is reachable and that the linked alert records still exist.',
        'Switch to Technical Details to inspect the linked alert IDs, incident description, and timeline.',
      ],
      unsupportedRuleIds: [],
      missingEvidenceFields: [],
      unavailableAlertIds,
      extractedEvidence,
    };
  }

  // 3. Identify supported rules among loaded alerts
  const supportedAlertsByRule = new Map<SupportedRuleId, Alert[]>();
  const unsupportedRuleIds: string[] = [];

  for (const alert of alerts) {
    const rawRule = readNonEmptyString(alert.rule_id) || 'UNKNOWN';
    if (rawRule in INCIDENT_EXPLANATION_TEMPLATES) {
      const typedRule = rawRule as SupportedRuleId;
      const existing = supportedAlertsByRule.get(typedRule) || [];
      existing.push(alert);
      supportedAlertsByRule.set(typedRule, existing);
    } else if (!unsupportedRuleIds.includes(rawRule)) {
      unsupportedRuleIds.push(rawRule);
    }
  }

  // Select highest-priority supported rule
  let primaryRuleId: SupportedRuleId | null = null;
  for (const candidate of RULE_PRIORITY) {
    if (supportedAlertsByRule.has(candidate)) {
      primaryRuleId = candidate;
      break;
    }
  }

  // 4. Unsupported detection rule type
  if (!primaryRuleId) {
    return {
      status: 'fallback',
      fallbackReason: 'unsupported_rule',
      headline: 'Unsupported Detection Type for Automated Explanation',
      message: `This incident is linked to detection rule${unsupportedRuleIds.length > 1 ? 's' : ''} (${unsupportedRuleIds.join(', ') || 'unknown'}), which does not have a predefined explanation template yet. Rather than guessing, EduSec is showing the raw technical evidence instead.`,
      guidance: [
        'Switch to Technical Details to examine the alert description, severity, forensic evidence fields, and timeline.',
        'Coordinate with a security analyst to interpret this alert type and document findings in Analyst Notes.',
      ],
      unsupportedRuleIds,
      missingEvidenceFields: [],
      unavailableAlertIds,
      extractedEvidence,
    };
  }

  const template = INCIDENT_EXPLANATION_TEMPLATES[primaryRuleId];
  const primaryAlerts = supportedAlertsByRule.get(primaryRuleId) || [];

  // 5. Check evidence sufficiency against template requirements
  const missingEvidenceFields = validateEvidenceForRule(
    primaryRuleId,
    primaryAlerts,
    extractedEvidence
  );

  if (missingEvidenceFields.length > 0) {
    return {
      status: 'fallback',
      fallbackReason: 'insufficient_evidence',
      headline: 'Insufficient Detection Evidence to Explain Safely',
      message: `This incident matched rule ${primaryRuleId} (${template.ruleName}), but required evidence fields (${missingEvidenceFields.join(', ')}) are missing from the alert payload. EduSec avoids generating claims that are not backed by recorded evidence.`,
      guidance: [
        'Switch to Technical Details to inspect whatever partial fields and timeline entries are available.',
        'Check the Security Events tab around the incident creation time for additional raw log context.',
      ],
      unsupportedRuleIds,
      missingEvidenceFields,
      unavailableAlertIds,
      extractedEvidence,
    };
  }

  const additionalRuleIds = Array.from(
    new Set([
      ...Array.from(supportedAlertsByRule.keys()).filter((id) => id !== primaryRuleId),
      ...unsupportedRuleIds,
    ])
  );

  return {
    status: 'supported',
    ruleId: template.ruleId,
    ruleName: template.ruleName,
    plainTitle: template.plainTitle,
    whatHappened: template.buildSummary(extractedEvidence),
    whyItMatters: template.potentialImpact,
    recommendedActions: template.recommendedRemediation,
    preventionTips: template.preventionGuidance,
    evidenceRequirements: template.evidenceRequirements,
    extractedEvidence,
    additionalRuleIds,
  };
}
