// @ts-ignore
import { describe, it } from 'node:test';
// @ts-ignore
import assert from 'node:assert';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SecurityEvent } from '../types/index.ts';
import {
  buildSecurityEventExplanation,
  extractEventEvidence,
} from './eventExplanation.ts';
import {
  buildNavigationRelativeUrl,
  readNavigationFromSearch,
} from './urlNavigation.ts';
import { SecurityEventInvestigationWorkspace } from '../components/events/SecurityEventInvestigationWorkspace.tsx';
import { EventsView } from '../components/events/EventsView.tsx';

function makeEvent(overrides: Partial<SecurityEvent> = {}): SecurityEvent {
  return {
    id: 'evt-uuid-100',
    event_type: 'authentication',
    timestamp: '2026-12-02T10:15:30.000Z',
    source_ip: '203.0.113.45',
    username: 'arjun',
    outcome: 'success',
    asset_id: 'kali-prod-01',
    metadata: {
      collector: 'edusec-journal-agent',
      source: 'systemd-journal',
      syslog_identifier: 'sshd',
      pid: '4120',
      cursor: 's=cursor-abc-123',
      raw_message: 'Accepted publickey for arjun from 203.0.113.45 port 51234 ssh2',
    },
    created_at: '2026-12-02T10:15:32.000Z',
    ...overrides,
  };
}

describe('EduSec Security Event Explanation & Full-Page Investigation Tests', () => {
  it('explains successful remote authentication calmly without treating normal sign-in as suspicious', () => {
    const ev = makeEvent({ event_type: 'authentication', outcome: 'success' });
    const exp = buildSecurityEventExplanation(ev);

    assert.strictEqual(exp.templateId, 'authentication_success');
    assert.strictEqual(exp.isFallback, false);
    assert.ok(exp.plainTitle.includes('arjun'));
    assert.ok(exp.whatHappened.join(' ').includes('203.0.113.45'));
    assert.ok(exp.whyItMatters.summary.toLowerCase().includes('not suspicious by itself'));
    assert.ok(exp.recommendedAction.steps.length >= 2);
    assert.ok(exp.prevention.length >= 2);
  });

  it('explains failed remote authentication accurately', () => {
    const ev = makeEvent({
      event_type: 'authentication',
      outcome: 'failure',
      username: 'root',
      metadata: {
        collector: 'edusec-journal-agent',
        source: 'systemd-journal',
        syslog_identifier: 'sshd',
        pid: '5511',
        cursor: 's=cursor-fail-1',
        raw_message: 'Failed password for root from 203.0.113.45 port 22 ssh2',
      },
    });
    const exp = buildSecurityEventExplanation(ev);

    assert.strictEqual(exp.templateId, 'authentication_failure');
    assert.strictEqual(exp.isFallback, false);
    assert.ok(exp.whatHappened.join(' ').includes('failed'));
    assert.ok(exp.whyItMatters.distinctionNote?.toLowerCase().includes('no access was granted'));
  });

  it('explains linux_auth sudo_command without framing normal sudo usage as an attack', () => {
    const ev = makeEvent({
      event_type: 'linux_auth',
      outcome: 'success',
      source_ip: null,
      username: 'saurav',
      asset_id: 'saurav',
      metadata: {
        collector: 'edusec-journal-agent',
        source: 'systemd-journal',
        syslog_identifier: 'sudo',
        action: 'sudo_command',
        runas: 'root',
        command_snippet: '/usr/bin/systemctl status edusec-collector',
        cursor: 's=cursor-sudo-1',
        raw_message: 'saurav : TTY=pts/0 ; PWD=/home/saurav ; USER=root ; COMMAND=/usr/bin/systemctl status edusec-collector',
      },
    });
    const exp = buildSecurityEventExplanation(ev);

    assert.strictEqual(exp.templateId, 'linux_auth_sudo_command');
    assert.strictEqual(exp.isFallback, false);
    assert.ok(exp.whatHappened.join(' ').includes('saurav'));
    assert.ok(exp.whatHappened.join(' ').includes('/usr/bin/systemctl status edusec-collector'));
    assert.ok(!exp.whatHappened.join(' ').toLowerCase().includes('source ip'));
    assert.ok(exp.whyItMatters.summary.toLowerCase().includes('normal during authorized system administration'));
    assert.strictEqual(
      exp.evidenceNotes[0],
      'Source IP was not recorded. This is consistent with local Linux session telemetry and does not establish malicious concealment.'
    );
  });

  it('produces concise confirmed sudo session_opened explanation without su or console login generalizations or authorization claims', () => {
    const ev = makeEvent({
      event_type: 'linux_auth',
      outcome: 'success',
      source_ip: null,
      username: 'saurav',
      asset_id: 'saurav',
      metadata: {
        collector: 'edusec-journal-agent',
        source: 'systemd-journal',
        syslog_identifier: 'sudo',
        action: 'session_opened',
        target_user: 'root',
        cursor: 's=cursor-sess-1',
        raw_message: 'pam_unix(sudo:session): session opened for user root(uid=0) by saurav(uid=1000)',
      },
    });
    const exp = buildSecurityEventExplanation(ev);

    assert.strictEqual(exp.templateId, 'linux_auth_session_opened');
    assert.strictEqual(exp.isFallback, false);
    const what = exp.whatHappened.join(' ');
    assert.ok(what.includes('The account saurav successfully opened a session as root on the Linux host saurav using sudo'));
    assert.ok(exp.whyItMatters.summary.includes('Root access provides extensive control over the system.'));

    const allText = [
      what,
      exp.whyItMatters.summary,
      exp.whyItMatters.distinctionNote || '',
      ...exp.recommendedAction.steps.map((s) => `${s.title} ${s.detail}`),
      ...exp.prevention.map((p) => `${p.title} ${p.detail}`),
      ...exp.evidenceNotes,
    ].join(' ');

    // Must not generalize to su or console login for confirmed sudo
    assert.ok(!/\bsu\b/i.test(allText));
    assert.ok(!allText.toLowerCase().includes('console login'));
    // Must not invent authorization claims for the user
    assert.ok(!allText.toLowerCase().includes('saurav is authorized'));
    assert.ok(!allText.toLowerCase().includes('saurav has permission'));

    // Single concise missing source IP note in evidenceNotes only
    assert.strictEqual(
      exp.evidenceNotes.filter((n) => n.includes('Source IP was not recorded')).length,
      1
    );
    assert.ok(!what.includes('Source IP'));
    assert.ok(!exp.whyItMatters.summary.includes('Source IP'));
  });

  it('handles missing target_user cleanly on session_opened without assuming root', () => {
    const ev = makeEvent({
      event_type: 'linux_auth',
      outcome: 'success',
      source_ip: null,
      username: 'ops_user',
      asset_id: 'node-02',
      metadata: {
        syslog_identifier: 'sudo',
        action: 'session_opened',
        raw_message: 'pam_unix(sudo:session): session opened by ops_user(uid=1001)',
      },
    });
    const exp = buildSecurityEventExplanation(ev);

    assert.strictEqual(exp.templateId, 'linux_auth_session_opened');
    assert.ok(exp.whatHappened.join(' ').includes('ops_user'));
    assert.ok(!exp.whatHappened.join(' ').includes('as root'));
    assert.ok(!exp.whyItMatters.summary.includes('Root access provides extensive control'));
  });

  it('falls back safely on unknown action within linux_auth without guessing utility', () => {
    const ev = makeEvent({
      event_type: 'linux_auth',
      outcome: 'success',
      source_ip: null,
      username: 'ops_user',
      metadata: {
        action: 'custom_pam_hook',
        syslog_identifier: 'custom-daemon',
        raw_message: 'custom pam hook ran',
      },
    });
    const exp = buildSecurityEventExplanation(ev);

    assert.strictEqual(exp.templateId, 'unknown_or_unsupported');
    assert.strictEqual(exp.isFallback, true);
    assert.ok(exp.whatHappened.join(' ').includes('custom_pam_hook'));
    assert.ok(!exp.whatHappened.join(' ').toLowerCase().includes('sudo'));
  });

  it('explains linux_auth failure variants cleanly (sudo_incorrect_password, failed_su, pam_auth_failure)', () => {
    const sudoFail = buildSecurityEventExplanation(
      makeEvent({
        event_type: 'linux_auth',
        outcome: 'failure',
        source_ip: null,
        metadata: { action: 'sudo_incorrect_password' },
      })
    );
    assert.strictEqual(sudoFail.templateId, 'linux_auth_failure');
    assert.ok(sudoFail.whatHappened.join(' ').toLowerCase().includes('incorrect sudo password'));

    const suFail = buildSecurityEventExplanation(
      makeEvent({
        event_type: 'linux_auth',
        outcome: 'failure',
        source_ip: null,
        metadata: { action: 'failed_su', target_user: 'root' },
      })
    );
    assert.strictEqual(suFail.templateId, 'linux_auth_failure');
    assert.ok(suFail.whatHappened.join(' ').includes('su'));
    assert.ok(suFail.whatHappened.join(' ').includes('root'));

    const pamFail = buildSecurityEventExplanation(
      makeEvent({
        event_type: 'linux_auth',
        outcome: 'failure',
        source_ip: null,
        metadata: { action: 'pam_auth_failure' },
      })
    );
    assert.strictEqual(pamFail.templateId, 'linux_auth_failure');
    assert.ok(pamFail.whatHappened.join(' ').includes('PAM'));
  });

  it('handles missing username, missing source IP, and empty metadata safely without inventing facts', () => {
    const ev = makeEvent({
      event_type: 'authentication',
      outcome: 'failure',
      username: null,
      source_ip: null,
      metadata: {},
    });
    const exp = buildSecurityEventExplanation(ev);

    assert.ok(exp.missingEvidenceFields.includes('username'));
    assert.ok(exp.missingEvidenceFields.includes('source_ip'));
    assert.ok(exp.missingEvidenceFields.includes('metadata'));
    assert.ok(exp.whatHappened.join(' ').toLowerCase().includes('unspecified account'));
    assert.ok(!exp.whatHappened.join(' ').toLowerCase().includes('anonymous attacker'));
    assert.ok(exp.evidenceNotes.some((n) => n.includes('Source IP was not recorded')));
  });

  it('provides safe fallback for unknown event types and incomplete records', () => {
    const unknownEv = makeEvent({
      event_type: 'firewall_packet_drop',
      outcome: 'unknown',
      username: null,
      metadata: { custom_rule: 'FW-99' },
    });
    const unknownExp = buildSecurityEventExplanation(unknownEv);

    assert.strictEqual(unknownExp.templateId, 'unknown_or_unsupported');
    assert.strictEqual(unknownExp.isFallback, true);
    assert.ok(unknownExp.plainTitle.includes('firewall_packet_drop'));
    assert.strictEqual(unknownExp.extractedEvidence.metadata.custom_rule, 'FW-99');

    const partialExp = buildSecurityEventExplanation({
      id: 'partial-1',
    });
    assert.strictEqual(partialExp.templateId, 'unknown_or_unsupported');
    assert.strictEqual(partialExp.isFallback, true);
    assert.strictEqual(partialExp.extractedEvidence.id, 'partial-1');
    assert.deepStrictEqual(partialExp.extractedEvidence.metadata, {});
  });

  it('preserves all technical evidence fields intact during extraction', () => {
    const ev = makeEvent();
    const extracted = extractEventEvidence(ev);

    assert.strictEqual(extracted.id, 'evt-uuid-100');
    assert.strictEqual(extracted.eventType, 'authentication');
    assert.strictEqual(extracted.outcome, 'success');
    assert.strictEqual(extracted.username, 'arjun');
    assert.strictEqual(extracted.sourceIp, '203.0.113.45');
    assert.strictEqual(extracted.assetId, 'kali-prod-01');
    assert.strictEqual(extracted.pid, '4120');
    assert.strictEqual(extracted.syslogIdentifier, 'sshd');
    assert.strictEqual(extracted.source, 'systemd-journal');
    assert.strictEqual(extracted.collector, 'edusec-journal-agent');
    assert.strictEqual(extracted.cursor, 's=cursor-abc-123');
    assert.ok(extracted.rawMessage?.includes('Accepted publickey'));
  });

  it('renders single recommendation numbering, Evidence note, and Original raw log separately in Simple Explanation', () => {
    const ev = makeEvent({
      event_type: 'linux_auth',
      outcome: 'success',
      source_ip: null,
      username: 'saurav',
      asset_id: 'saurav',
      metadata: {
        collector: 'edusec-journal-agent',
        source: 'systemd-journal',
        syslog_identifier: 'sudo',
        action: 'session_opened',
        target_user: 'root',
        cursor: 's=cursor-sess-1',
        raw_message: 'pam_unix(sudo:session): session opened for user root(uid=0) by saurav(uid=1000)',
      },
    });
    const html = renderToStaticMarkup(
      React.createElement(SecurityEventInvestigationWorkspace, {
        eventId: ev.id,
        initialEvent: ev,
        onClose: () => {},
      })
    );

    assert.ok(html.includes('id="event-panel-simple"'));
    assert.ok(!html.includes('id="event-panel-technical"'));
    assert.ok(html.includes('Evidence note'));
    assert.ok(html.includes('Original raw log'));
    assert.ok(html.includes('pam_unix(sudo:session): session opened for user root(uid=0) by saurav(uid=1000)'));
    // Single native <ol class="...list-decimal..."> numbering without duplicate round number badges
    assert.ok(html.includes('list-decimal'));
    assert.ok(!html.includes('rounded-full border border-[#EAB308] bg-[#FACC15]'));
    // Source IP note should appear once, not duplicated
    assert.strictEqual(html.split('Source IP was not recorded.').length - 1, 1);
  });

  it('renders complete preserved Technical Details when switched to technical mode', () => {
    const html = renderToStaticMarkup(
      React.createElement(SecurityEventInvestigationWorkspace, {
        eventId: 'evt-uuid-100',
        initialEvent: makeEvent(),
        initialViewMode: 'technical',
        onClose: () => {},
      })
    );

    assert.ok(html.includes('id="event-panel-technical"'));
    assert.ok(!html.includes('id="event-panel-simple"'));
    assert.ok(html.includes('Technical Details &amp; Preserved Evidence'));
    assert.ok(html.includes('Raw Event Message'));
    assert.ok(html.includes('Raw Metadata JSON'));
    assert.ok(html.includes('s=cursor-abc-123'));
    assert.ok(html.includes('4120'));
    assert.ok(html.includes('sshd'));
    assert.ok(html.includes('systemd-journal'));
    assert.ok(html.includes('edusec-journal-agent'));
    assert.ok(html.includes('Copy Metadata JSON'));
  });

  it('renders full-page workspace inside EventsView when selectedEventId is active and preserves URL navigation round-trip', () => {
    const ev = makeEvent();
    const openHtml = renderToStaticMarkup(
      React.createElement(EventsView, {
        events: [ev],
        totalEvents: 1,
        loading: false,
        error: null,
        page: 0,
        pageSize: 50,
        onPageChange: () => {},
        onPageSizeChange: () => {},
        onRefresh: () => {},
        selectedEventId: ev.id,
        selectedEventInitial: ev,
        onSelectEvent: () => {},
      })
    );

    assert.ok(openHtml.includes('Security Event Investigation'));
    assert.ok(openHtml.includes('Back to Security Events'));

    const urlWithEvent = buildNavigationRelativeUrl('/', '', '', 'events', 'evt-uuid-100');
    assert.strictEqual(urlWithEvent, '/?tab=events&event=evt-uuid-100');
    assert.deepStrictEqual(readNavigationFromSearch('?tab=events&event=evt-uuid-100'), {
      tab: 'events',
      eventId: 'evt-uuid-100',
    });
  });
});
