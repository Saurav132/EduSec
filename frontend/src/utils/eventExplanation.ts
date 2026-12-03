import type { EventOutcome, SecurityEvent } from '../types';
import { formatIstDateTime, parseDate } from './dateUtils';

export type EventTemplateId =
  | 'authentication_success'
  | 'authentication_failure'
  | 'authentication_unknown'
  | 'linux_auth_sudo_command'
  | 'linux_auth_session_opened'
  | 'linux_auth_failure'
  | 'linux_auth_success'
  | 'unknown_or_unsupported';

export interface EventRemediationStep {
  step: number;
  title: string;
  detail: string;
}

export interface EventPreventionTip {
  title: string;
  detail: string;
}

export interface ExtractedEventEvidence {
  id: string;
  eventType: string;
  outcome: EventOutcome | string;
  username: string | null;
  sourceIp: string | null;
  assetId: string | null;
  timestamp: string | null;
  timestampIst: string;
  timestampUtc: string;
  createdAt: string | null;
  createdAtIst: string;
  createdAtUtc: string;
  rawMessage: string | null;
  cursor: string | null;
  action: string | null;
  pid: string | null;
  syslogIdentifier: string | null;
  source: string | null;
  collector: string | null;
  runas: string | null;
  targetUser: string | null;
  commandSnippet: string | null;
  metadata: Record<string, unknown>;
  hasMetadata: boolean;
}

export interface SecurityEventExplanation {
  templateId: EventTemplateId;
  templateLabel: string;
  isFallback: boolean;
  plainTitle: string;
  whatHappened: string[];
  whyItMatters: {
    summary: string;
    distinctionNote?: string;
  };
  recommendedAction: {
    disclaimer: string;
    steps: EventRemediationStep[];
  };
  prevention: EventPreventionTip[];
  missingEvidenceFields: string[];
  evidenceNotes: string[];
  extractedEvidence: ExtractedEventEvidence;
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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeOutcome(outcome: unknown): EventOutcome | string {
  const s = readString(outcome);
  if (!s) return 'unknown';
  const lower = s.toLowerCase();
  if (lower === 'success' || lower === 'failure' || lower === 'unknown') {
    return lower;
  }
  return s;
}

/**
 * Extracts normalized event attributes and collector metadata fields without discarding
 * or mutating any raw evidence values.
 */
export function extractEventEvidence(
  event: Partial<SecurityEvent> | SecurityEvent
): ExtractedEventEvidence {
  const metadata = isPlainRecord(event.metadata) ? event.metadata : {};
  const hasMetadata = Object.keys(metadata).length > 0;

  const rawTs = readString(event.timestamp);
  const parsedTs = parseDate(rawTs);
  const rawCreated = readString(event.created_at);
  const parsedCreated = parseDate(rawCreated);

  return {
    id: readString(event.id) || 'Unknown ID',
    eventType: readString(event.event_type) || 'unknown',
    outcome: normalizeOutcome(event.outcome),
    username: readString(event.username),
    sourceIp: readString(event.source_ip),
    assetId: readString(event.asset_id),
    timestamp: rawTs,
    timestampIst: rawTs ? formatIstDateTime(rawTs) : '—',
    timestampUtc: parsedTs ? parsedTs.toUTCString().replace('GMT', 'UTC') : rawTs || '—',
    createdAt: rawCreated,
    createdAtIst: rawCreated ? formatIstDateTime(rawCreated) : '—',
    createdAtUtc: parsedCreated ? parsedCreated.toUTCString().replace('GMT', 'UTC') : rawCreated || '—',
    rawMessage: readString(metadata.raw_message),
    cursor: readString(metadata.cursor),
    action: readString(metadata.action),
    pid: readString(metadata.pid),
    syslogIdentifier: readString(metadata.syslog_identifier),
    source: readString(metadata.source),
    collector: readString(metadata.collector),
    runas: readString(metadata.runas),
    targetUser: readString(metadata.target_user),
    commandSnippet: readString(metadata.command_snippet),
    metadata,
    hasMetadata,
  };
}

function describeUser(ev: ExtractedEventEvidence): string {
  return ev.username ? `account ${ev.username}` : 'an unspecified account (username not recorded)';
}

function describeAsset(ev: ExtractedEventEvidence): string {
  return ev.assetId ? `host ${ev.assetId}` : 'an unspecified host';
}

function formatOptionalSourceIpSuffix(ev: ExtractedEventEvidence): string {
  return ev.sourceIp ? ` from source IP ${ev.sourceIp}` : '';
}

function isConfirmedSudoSession(ev: ExtractedEventEvidence): boolean {
  const syslog = ev.syslogIdentifier?.toLowerCase() || '';
  const raw = ev.rawMessage?.toLowerCase() || '';
  return syslog === 'sudo' || raw.includes('pam_unix(sudo:') || /\bsudo\b/.test(raw);
}

function detectLocalSessionUtility(ev: ExtractedEventEvidence): 'sudo' | 'su' | null {
  if (isConfirmedSudoSession(ev)) {
    return 'sudo';
  }
  const syslog = ev.syslogIdentifier?.toLowerCase() || '';
  const raw = ev.rawMessage?.toLowerCase() || '';
  if (syslog === 'su' || raw.includes('pam_unix(su:')) {
    return 'su';
  }
  return null;
}

function buildEvidenceNotes(ev: ExtractedEventEvidence, isLocalLinux: boolean): {
  missingFields: string[];
  notes: string[];
} {
  const missingFields: string[] = [];
  const notes: string[] = [];

  if (!ev.sourceIp) {
    missingFields.push('source_ip');
    if (isLocalLinux) {
      notes.push(
        'Source IP was not recorded. This is consistent with local Linux session telemetry and does not establish malicious concealment.'
      );
    } else {
      notes.push(
        'Source IP was not recorded in this event. Network origin evidence is unavailable and does not establish malicious concealment.'
      );
    }
  }

  if (!ev.username) {
    missingFields.push('username');
    notes.push('Username was not recorded in this event.');
  }

  if (!ev.hasMetadata) {
    missingFields.push('metadata');
    notes.push('Structured metadata is empty; only top-level event fields are available.');
  } else if (!ev.rawMessage) {
    missingFields.push('metadata.raw_message');
    notes.push('No raw log excerpt was included in event metadata.');
  }

  return { missingFields, notes };
}

const KNOWN_LINUX_ACTIONS = new Set([
  'sudo_command',
  'session_opened',
  'pam_auth_failure',
  'sudo_incorrect_password',
  'failed_su',
]);

function classifyTemplate(ev: ExtractedEventEvidence): EventTemplateId {
  const normalizedType = ev.eventType.toLowerCase();
  const outcome = String(ev.outcome).toLowerCase();
  const action = ev.action?.toLowerCase() || '';

  if (normalizedType === 'authentication') {
    if (outcome === 'success') return 'authentication_success';
    if (outcome === 'failure') return 'authentication_failure';
    return 'authentication_unknown';
  }

  if (normalizedType === 'linux_auth') {
    if (action && !KNOWN_LINUX_ACTIONS.has(action)) {
      return 'unknown_or_unsupported';
    }
    if (action === 'sudo_command') return 'linux_auth_sudo_command';
    if (action === 'session_opened') return 'linux_auth_session_opened';
    if (
      outcome === 'failure' ||
      action === 'pam_auth_failure' ||
      action === 'sudo_incorrect_password' ||
      action === 'failed_su'
    ) {
      return 'linux_auth_failure';
    }
    if (outcome === 'success') return 'linux_auth_success';
    return 'unknown_or_unsupported';
  }

  return 'unknown_or_unsupported';
}

const STANDARD_DISCLAIMER =
  'EduSec records and explains telemetry passively—it does not automatically block IP addresses, terminate sessions, or modify accounts.';

/**
 * Generates a deterministic, plain-language explanation strictly from recorded SecurityEvent
 * fields and metadata without inventing context or exaggerating normal operations.
 */
export function buildSecurityEventExplanation(
  event: Partial<SecurityEvent> | SecurityEvent
): SecurityEventExplanation {
  const ev = extractEventEvidence(event);
  const templateId = classifyTemplate(ev);
  const isLocalLinux = ev.eventType.toLowerCase() === 'linux_auth';
  const { missingFields, notes: evidenceNotes } = buildEvidenceNotes(ev, isLocalLinux);

  const timeClause = ev.timestampIst !== '—' ? ` at ${ev.timestampIst}` : '';
  const servicePhrase = ev.syslogIdentifier ? ` via "${ev.syslogIdentifier}"` : '';

  switch (templateId) {
    case 'authentication_success': {
      return {
        templateId,
        templateLabel: 'Remote Authentication (Success)',
        isFallback: false,
        plainTitle: `Successful Sign-In Recorded for ${ev.username || 'Recorded Session'}`,
        whatHappened: [
          `The ${describeUser(ev)} successfully signed in on ${describeAsset(ev)}${servicePhrase}${formatOptionalSourceIpSuffix(ev)}${timeClause}.`,
        ],
        whyItMatters: {
          summary:
            'Successful sign-ins establish an active session on the system and create an audit trail of when and where access occurred. This activity is normal for authorized users and is not suspicious by itself unless the timing, host, or source IP is unexpected.',
        },
        recommendedAction: {
          disclaimer: STANDARD_DISCLAIMER,
          steps: [
            {
              step: 1,
              title: 'Confirm that the sign-in was expected',
              detail: ev.sourceIp
                ? `Verify whether ${ev.username || 'the account owner'} expected to connect from ${ev.sourceIp} to ${describeAsset(ev)}.`
                : `Verify whether access to ${describeAsset(ev)} around this time was expected.`,
            },
            {
              step: 2,
              title: 'Check nearby Alerts only if unfamiliar',
              detail:
                'If the sign-in looks unexpected, inspect Alerts for preceding failed login attempts (NG-AUTH-002) and subsequent host activity.',
            },
          ],
        },
        prevention: [
          {
            title: 'Use SSH key-based authentication and MFA',
            detail:
              'Requiring public-key authentication and Multi-Factor Authentication reduces the risk of unauthorized remote logins even if a password leaks.',
          },
          {
            title: 'Restrict direct administrative SSH logins',
            detail:
              'Disable direct root SSH password logins and require named user accounts for clear accountability.',
          },
        ],
        missingEvidenceFields: missingFields,
        evidenceNotes,
        extractedEvidence: ev,
      };
    }

    case 'authentication_failure': {
      return {
        templateId,
        templateLabel: 'Remote Authentication (Failure)',
        isFallback: false,
        plainTitle: `Rejected Sign-In Attempt for ${ev.username || 'Targeted Account'}`,
        whatHappened: [
          `An authentication attempt for ${describeUser(ev)} failed on ${describeAsset(ev)}${servicePhrase}${formatOptionalSourceIpSuffix(ev)}${timeClause}.`,
        ],
        whyItMatters: {
          summary:
            'Failed authentication entries show rejected sign-in attempts. An isolated failure is often a mistyped password or expired key, whereas repeated failures in a short window can indicate password guessing.',
          distinctionNote:
            'No access was granted in this event because the authentication check failed.',
        },
        recommendedAction: {
          disclaimer: STANDARD_DISCLAIMER,
          steps: [
            {
              step: 1,
              title: 'Check for repeated failures or linked alerts',
              detail: ev.sourceIp
                ? `Search Security Events and Alerts for ${ev.sourceIp} to see whether this was a single mistake or part of repeated attempts.`
                : 'Check nearby Security Events on the same host to see whether multiple failures occurred together.',
            },
            {
              step: 2,
              title: 'Confirm with the account holder if recurring',
              detail:
                'If failures repeat, verify whether an authorized user or service script is retrying an outdated credential.',
            },
          ],
        },
        prevention: [
          {
            title: 'Enable login rate-limiting (such as Fail2ban or SSH MaxAuthTries)',
            detail:
              'Throttling repeated authentication failures slows automated password guessing.',
          },
          {
            title: 'Prefer SSH keys and MFA over passwords',
            detail:
              'Require SSH key pairs and MFA where supported so guessed passwords cannot succeed.',
          },
        ],
        missingEvidenceFields: missingFields,
        evidenceNotes,
        extractedEvidence: ev,
      };
    }

    case 'authentication_unknown': {
      return {
        templateId,
        templateLabel: 'Authentication Event (Unclear Outcome)',
        isFallback: true,
        plainTitle: 'Authentication Event With Unspecified Outcome',
        whatHappened: [
          `An authentication event for ${describeUser(ev)} was recorded on ${describeAsset(ev)}${servicePhrase}${formatOptionalSourceIpSuffix(ev)}${timeClause} with outcome "${ev.outcome}".`,
        ],
        whyItMatters: {
          summary:
            'Because the recorded outcome does not state clearly whether authentication succeeded or failed, the raw log message must be checked before drawing conclusions.',
        },
        recommendedAction: {
          disclaimer: STANDARD_DISCLAIMER,
          steps: [
            {
              step: 1,
              title: 'Inspect Technical Details and raw log output',
              detail:
                'Read the raw log message and metadata fields to see what the underlying service reported.',
            },
            {
              step: 2,
              title: 'Check surrounding events on the same host',
              detail: `Review adjacent events on ${describeAsset(ev)} around this timestamp for clearer follow-up activity.`,
            },
          ],
        },
        prevention: [
          {
            title: 'Keep structured authentication logging consistent',
            detail:
              'Ensure SSH and PAM log formats remain consistent so event outcomes are recorded unambiguously.',
          },
        ],
        missingEvidenceFields: missingFields,
        evidenceNotes,
        extractedEvidence: ev,
      };
    }

    case 'linux_auth_sudo_command': {
      const targetRole = ev.runas ? ` as ${ev.runas}` : '';
      const cmdPart = ev.commandSnippet ? ` (command excerpt: "${ev.commandSnippet}")` : '';
      return {
        templateId,
        templateLabel: 'Linux Privileged Command (sudo)',
        isFallback: false,
        plainTitle: `Command Executed via sudo by ${ev.username || 'Local User'}`,
        whatHappened: [
          `The ${describeUser(ev)} ran a command${targetRole} on the Linux ${describeAsset(ev)} using sudo${cmdPart}${timeClause}.`,
        ],
        whyItMatters: {
          summary:
            'Commands run via sudo execute with elevated privileges. This is normal during authorized system administration, but unexpected privileged commands should be reviewed.',
        },
        recommendedAction: {
          disclaimer: STANDARD_DISCLAIMER,
          steps: [
            {
              step: 1,
              title: 'Confirm that the sudo command was expected',
              detail: ev.commandSnippet
                ? `Verify whether "${ev.commandSnippet}" matches expected administrative work on ${describeAsset(ev)}.`
                : `Verify whether administrative command activity on ${describeAsset(ev)} was planned.`,
            },
            {
              step: 2,
              title: 'Check whether the initiating account should have sudo access',
              detail: ev.username
                ? `Confirm that ${ev.username} is permitted to run commands${targetRole || ' with elevated privileges'} under your host sudoers policy.`
                : 'Inspect nearby audit entries to identify the initiating user and confirm sudo permissions.',
            },
            {
              step: 3,
              title: 'Review nearby authentication events if unfamiliar',
              detail:
                'If the activity is unexpected, inspect recent SSH logins and local session events on the same host.',
            },
          ],
        },
        prevention: [
          {
            title: 'Scope sudoers rules to required privileges',
            detail:
              'Limit sudo permissions to authorized accounts and specific administrative commands where practical.',
          },
          {
            title: 'Review administrative activity regularly',
            detail:
              'Centralize journal logs and periodically audit sudo usage across hosts.',
          },
        ],
        missingEvidenceFields: missingFields,
        evidenceNotes,
        extractedEvidence: ev,
      };
    }

    case 'linux_auth_session_opened': {
      const utility = detectLocalSessionUtility(ev);
      const userPhrase = ev.username ? `account ${ev.username}` : 'an unspecified account';
      const hostPhrase = ev.assetId ? `the Linux host ${ev.assetId}` : 'an unspecified Linux host';
      const asTargetPhrase = ev.targetUser ? ` as ${ev.targetUser}` : '';
      const viaUtilityPhrase = utility ? ` using ${utility}` : '';

      const whatHappenedText = `The ${userPhrase} successfully opened a session${asTargetPhrase} on ${hostPhrase}${viaUtilityPhrase}${timeClause ? ` (${ev.timestampIst})` : ''}.`.replace(
        /\s+\./,
        '.'
      );

      const isRootTarget = ev.targetUser?.toLowerCase() === 'root';
      const whyItMattersSummary = isRootTarget
        ? 'Root access provides extensive control over the system. This activity is normal for authorized administration, but unexpected privilege changes should be investigated.'
        : ev.targetUser
          ? `Opening a local session as ${ev.targetUser} grants access to that account's permissions and files. This activity is normal for authorized administration, but unexpected session transitions should be investigated.`
          : 'Opening a local privileged or user session changes the active host context. This activity is normal for authorized administration, but unexpected sessions should be investigated.';

      const privilegeCheckTitle = isRootTarget
        ? 'Check whether the initiating account should have root privileges.'
        : ev.targetUser
          ? `Check whether the initiating account should have access as ${ev.targetUser}.`
          : 'Check whether the initiating account is permitted to open this local session.';

      const nearbyStepTitle =
        utility === 'sudo'
          ? 'If unfamiliar, review nearby sudo commands and authentication events.'
          : 'If unfamiliar, review nearby local activity and authentication events.';

      const sessionPreventionTip =
        utility === 'sudo'
          ? isRootTarget
            ? 'Prefer individual audited sudo commands over long-lived root sessions.'
            : 'Prefer individual audited sudo commands over opening persistent interactive shells.'
          : 'Avoid long-lived shared shells and require individual named accounts before switching privileges.';

      return {
        templateId,
        templateLabel: utility === 'sudo' ? 'Linux sudo Session Opened' : 'Linux Local Session Opened',
        isFallback: false,
        plainTitle: isRootTarget
          ? `Root Session Opened${ev.username ? ` by ${ev.username}` : ''} via ${utility || 'Local Auth'}`
          : `Local Session Opened${ev.targetUser ? ` for ${ev.targetUser}` : ''}`,
        whatHappened: [whatHappenedText],
        whyItMatters: {
          summary: whyItMattersSummary,
        },
        recommendedAction: {
          disclaimer: STANDARD_DISCLAIMER,
          steps: [
            {
              step: 1,
              title: 'Confirm that the privileged session was expected.',
              detail: ev.username
                ? `Verify whether ${ev.username} expected to open a session${asTargetPhrase} on ${ev.assetId || 'this host'}.`
                : 'Verify whether a local session transition on this host was planned.',
            },
            {
              step: 2,
              title: nearbyStepTitle,
              detail:
                'Inspect adjacent Security Events around this timestamp to see what commands or sign-ins occurred before and after the session opened.',
            },
            {
              step: 3,
              title: privilegeCheckTitle,
              detail:
                'Confirm host sudoers/PAM group membership rather than assuming prior authorization from this single log entry.',
            },
          ],
        },
        prevention: [
          {
            title: sessionPreventionTip,
            detail:
              'Running discrete commands makes it clear which exact action was performed without keeping an elevated shell open.',
          },
          {
            title: 'Restrict privileged access to authorized accounts.',
            detail:
              'Limit sudo and administrative group membership only to accounts that actively need it.',
          },
          {
            title: 'Review administrative activity regularly.',
            detail:
              'Periodically audit local privilege transitions and unexpected administrative sessions.',
          },
        ],
        missingEvidenceFields: missingFields,
        evidenceNotes,
        extractedEvidence: ev,
      };
    }

    case 'linux_auth_failure': {
      const action = ev.action?.toLowerCase();
      let detailLine = `A local Linux authentication check failed for ${describeUser(ev)} on the Linux ${describeAsset(ev)}${servicePhrase}${timeClause}.`;

      if (action === 'sudo_incorrect_password') {
        detailLine = `An incorrect sudo password was entered for ${describeUser(ev)} on the Linux ${describeAsset(ev)}${timeClause}.`;
      } else if (action === 'failed_su') {
        const targetPart = ev.targetUser ? ` to switch to ${ev.targetUser}` : '';
        detailLine = `The ${describeUser(ev)} failed a local "su" authentication attempt${targetPart} on the Linux ${describeAsset(ev)}${timeClause}.`;
      } else if (action === 'pam_auth_failure') {
        detailLine = `PAM rejected a local authentication attempt for ${describeUser(ev)} on the Linux ${describeAsset(ev)}${servicePhrase}${timeClause}.`;
      }

      return {
        templateId,
        templateLabel: 'Local Linux Auth Failure',
        isFallback: false,
        plainTitle: `Failed Local Privilege or PAM Check on ${ev.assetId || 'Linux Host'}`,
        whatHappened: [detailLine],
        whyItMatters: {
          summary:
            'Local authentication failures indicate that a password or PAM check was denied on the host. A single failure is often a mistyped password, while repeated failures or unexpected target accounts warrant review.',
          distinctionNote:
            'Access or privilege escalation was denied for this failed attempt.',
        },
        recommendedAction: {
          disclaimer: STANDARD_DISCLAIMER,
          steps: [
            {
              step: 1,
              title: 'Verify with the host user whether this was a typo',
              detail: ev.username
                ? `Check whether ${ev.username} was actively using ${describeAsset(ev)} at this time.`
                : `Check who was using ${describeAsset(ev)} around this timestamp.`,
            },
            {
              step: 2,
              title: 'Review nearby events for repeated failures',
              detail:
                'Inspect recent authentication and linux_auth events on the same host for patterns of repeated failure.',
            },
          ],
        },
        prevention: [
          {
            title: 'Restrict local privilege groups to authorized accounts',
            detail:
              'Keep sudo and administrative groups minimal and disable interactive logins on service accounts.',
          },
          {
            title: 'Audit repeated local failures periodically',
            detail:
              'Monitoring repeated local auth failures helps catch misconfigured scripts or unauthorized local probing.',
          },
        ],
        missingEvidenceFields: missingFields,
        evidenceNotes,
        extractedEvidence: ev,
      };
    }

    case 'linux_auth_success': {
      return {
        templateId,
        templateLabel: 'Local Linux Authentication (Success)',
        isFallback: false,
        plainTitle: `Local Linux Authentication Succeeded on ${ev.assetId || 'Linux Host'}`,
        whatHappened: [
          `A local Linux authentication event with outcome "success" occurred for ${describeUser(ev)} on the Linux ${describeAsset(ev)}${servicePhrase}${timeClause}.`,
        ],
        whyItMatters: {
          summary:
            'Local authentication events record routine PAM or local session activity on Linux hosts. Check Technical Details only if the user, host, or timing is unexpected.',
        },
        recommendedAction: {
          disclaimer: STANDARD_DISCLAIMER,
          steps: [
            {
              step: 1,
              title: 'Inspect Technical Details for underlying service context',
              detail:
                'Check the raw message and syslog identifier in Technical Details if further detail is needed.',
            },
            {
              step: 2,
              title: 'Confirm expected host activity if unfamiliar',
              detail: `Verify with the owner of ${describeAsset(ev)} if the activity was unexpected.`,
            },
          ],
        },
        prevention: [
          {
            title: 'Use individual named accounts for local administration',
            detail:
              'Avoid shared local credentials so every host action remains clearly attributable.',
          },
        ],
        missingEvidenceFields: missingFields,
        evidenceNotes,
        extractedEvidence: ev,
      };
    }

    case 'unknown_or_unsupported':
    default: {
      const recordedSummaryParts: string[] = [
        `event type "${ev.eventType}"`,
        `outcome "${ev.outcome}"`,
      ];
      if (ev.action) recordedSummaryParts.push(`action "${ev.action}"`);
      if (ev.username) recordedSummaryParts.push(`account ${ev.username}`);
      if (ev.assetId) recordedSummaryParts.push(`host ${ev.assetId}`);
      if (ev.sourceIp) recordedSummaryParts.push(`source IP ${ev.sourceIp}`);

      return {
        templateId: 'unknown_or_unsupported',
        templateLabel: ev.action ? 'Unsupported Event Action' : 'Unsupported / Custom Event Type',
        isFallback: true,
        plainTitle: ev.action
          ? `Security Event: ${ev.eventType} / ${ev.action}`
          : `Security Event: ${ev.eventType} (${ev.outcome})`,
        whatHappened: [
          `EduSec ingested a record with ${recordedSummaryParts.join(', ')}${servicePhrase}${timeClause}. Because this event type or action does not match a specialized template, only recorded fields are summarized.`,
        ],
        whyItMatters: {
          summary:
            'Unclassified event types or actions cannot be labeled automatically as benign or suspicious without inspecting the raw log message and full metadata.',
        },
        recommendedAction: {
          disclaimer: STANDARD_DISCLAIMER,
          steps: [
            {
              step: 1,
              title: 'Switch to Technical Details to read the preserved evidence',
              detail:
                'Examine the raw log message, action tag, syslog identifier, and metadata JSON.',
            },
            {
              step: 2,
              title: 'Check adjacent events on the same host',
              detail: `Review nearby events on ${describeAsset(ev)} around this timestamp for operational context.`,
            },
          ],
        },
        prevention: [
          {
            title: 'Normalize new event sources consistently',
            detail:
              'Ensure collector rules populate action, outcome, username, and asset_id cleanly when onboarding new log sources.',
          },
        ],
        missingEvidenceFields: missingFields,
        evidenceNotes,
        extractedEvidence: ev,
      };
    }
  }
}
