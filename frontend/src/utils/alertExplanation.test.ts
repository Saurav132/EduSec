// @ts-ignore
import { describe, it } from 'node:test';
// @ts-ignore
import assert from 'node:assert';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Alert, Incident, SecurityEvent } from '../types/index.ts';
import { buildAlertExplanation, extractAlertEvidence } from './alertExplanation.ts';
import { AlertInvestigationWorkspace } from '../components/alerts/AlertInvestigationWorkspace.tsx';
import { AlertsView } from '../components/alerts/AlertsView.tsx';
import { SecurityEventInvestigationWorkspace } from '../components/events/SecurityEventInvestigationWorkspace.tsx';
import { IncidentInvestigationWorkspace } from '../components/incidents/IncidentInvestigationWorkspace.tsx';

function makeAuth001Alert(overrides: Partial<Alert> = {}): Alert {
  return {
    id: 'ALT-001',
    rule_id: 'NG-AUTH-001',
    title: 'Repeated Failed Logins Detected from IP 203.0.113.45',
    description: 'Detected 7 failed login attempts from IP 203.0.113.45 within 300s.',
    severity: 'high',
    status: 'open',
    related_event_ids: ['EVT-1', 'EVT-2', 'EVT-3'],
    evidence: {
      rule_id: 'NG-AUTH-001',
      source_ip: '203.0.113.45',
      failed_attempts_count: 7,
      threshold: 5,
      window_seconds: 300,
      window_start: '2026-06-01T10:00:00Z',
      window_end: '2026-06-01T10:05:00Z',
      targeted_usernames: ['admin', 'saurav'],
      supporting_event_ids: ['EVT-1', 'EVT-2', 'EVT-3'],
    },
    fingerprint: 'a'.repeat(64),
    created_at: '2026-06-01T10:05:01Z',
    ...overrides,
  };
}

function makeAuth002Alert(overrides: Partial<Alert> = {}): Alert {
  return {
    id: 'ALT-002',
    rule_id: 'NG-AUTH-002',
    title: 'Successful Login After Repeated Failures for user "operator" from IP 198.51.100.12',
    description: 'Account "operator" successfully authenticated after 4 prior failed logins.',
    severity: 'critical',
    status: 'acknowledged',
    related_event_ids: ['EVT-10', 'EVT-11', 'EVT-99'],
    evidence: {
      rule_id: 'NG-AUTH-002',
      source_ip: '198.51.100.12',
      successful_event_id: 'EVT-99',
      successful_timestamp: '2026-06-01T12:10:00Z',
      successful_username: 'operator',
      preceding_failed_count: 4,
      threshold: 3,
      window_seconds: 600,
      window_start: '2026-06-01T12:00:00Z',
      window_end: '2026-06-01T12:10:00Z',
      preceding_failed_event_ids: ['EVT-10', 'EVT-11'],
      targeted_failed_usernames: ['operator', 'root'],
    },
    fingerprint: 'b'.repeat(64),
    created_at: '2026-06-01T12:10:02Z',
    ...overrides,
  };
}

describe('EduSec Alert Explanation Engine & Unified Investigation Workspaces', () => {
  it('explains NG-AUTH-001 cleanly using recorded evidence without claiming compromise', () => {
    const alert = makeAuth001Alert();
    const result = buildAlertExplanation(alert);

    assert.equal(result.templateId, 'repeated_failed_logins');
    assert.equal(result.isFallback, false);
    assert.match(result.plainTitle, /203\.0\.113\.45/);

    const joinedWhatHappened = result.whatHappened.join(' ');
    assert.match(joinedWhatHappened, /NG-AUTH-001/);
    assert.match(joinedWhatHappened, /7 failed authentication attempts/);
    assert.match(joinedWhatHappened, /203\.0\.113\.45/);
    assert.match(joinedWhatHappened, /5 minutes \(300s\)/);
    assert.match(joinedWhatHappened, /threshold of 5 failures/);
    assert.match(joinedWhatHappened, /admin, saurav/);

    assert.match(
      result.whyItMatters.contextNote ?? '',
      /No successful sign-in is claimed by this rule alone/
    );
    assert.equal(result.recommendedAction.steps.length, 4);
    assert.equal(result.prevention.length, 3);
    assert.deepEqual(result.missingEvidenceFields, []);
  });

  it('explains NG-AUTH-002 accurately with preceding failure count and successful login reference', () => {
    const alert = makeAuth002Alert();
    const result = buildAlertExplanation(alert);

    assert.equal(result.templateId, 'login_after_failures');
    assert.equal(result.isFallback, false);
    assert.match(result.plainTitle, /operator/);
    assert.match(result.plainTitle, /198\.51\.100\.12/);

    const joinedWhatHappened = result.whatHappened.join(' ');
    assert.match(joinedWhatHappened, /4 preceding failed login attempts/);
    assert.match(joinedWhatHappened, /for account "operator"/);
    assert.match(joinedWhatHappened, /10 minutes \(600s\)/);
    assert.match(joinedWhatHappened, /operator, root/);
    assert.equal(result.extractedEvidence.successfulEventId, 'EVT-99');
    assert.deepEqual(result.extractedEvidence.relatedEventIds, ['EVT-10', 'EVT-11', 'EVT-99']);
  });

  it('falls back safely on unknown rules and sparse evidence without inventing facts', () => {
    const unknownAlert: Alert = {
      id: 'ALT-999',
      rule_id: 'CUSTOM-PORT-007',
      title: 'Custom Network Telemetry Alert',
      description: 'Threshold crossed on experimental collector rule.',
      severity: 'medium',
      status: 'open',
      related_event_ids: [],
      evidence: { custom_metric: 42 },
      fingerprint: 'c'.repeat(64),
      created_at: '2026-06-01T14:00:00Z',
    };

    const unknownResult = buildAlertExplanation(unknownAlert);
    assert.equal(unknownResult.templateId, 'unknown_or_unsupported');
    assert.equal(unknownResult.isFallback, true);
    assert.match(unknownResult.templateLabel, /CUSTOM-PORT-007/);
    assert.equal(unknownResult.extractedEvidence.sourceIp, null);
    assert.deepEqual(unknownResult.extractedEvidence.affectedUsernames, []);
    assert.ok(unknownResult.missingEvidenceFields.includes('source_ip'));

    const unknownText = [
      ...unknownResult.whatHappened,
      unknownResult.whyItMatters.summary,
      unknownResult.whyItMatters.contextNote ?? '',
      ...unknownResult.evidenceNotes,
    ].join(' ');
    assert.match(unknownText, /CUSTOM-PORT-007/);
    assert.doesNotMatch(unknownText, /brute-force|ransomware|malware/i);

    const sparseAlert: Alert = {
      id: 'ALT-SPARSE',
      rule_id: 'NG-AUTH-001',
      title: 'Repeated Failed Logins',
      description: '',
      severity: 'high',
      status: 'open',
      related_event_ids: [],
      evidence: {},
      fingerprint: 'd'.repeat(64),
      created_at: '2026-06-01T15:00:00Z',
    };

    const ev = extractAlertEvidence(sparseAlert);
    assert.equal(ev.hasEvidence, false);
    assert.equal(ev.sourceIp, null);
    assert.equal(ev.failedCount, null);

    const sparseResult = buildAlertExplanation(sparseAlert);
    assert.equal(sparseResult.templateId, 'repeated_failed_logins');
    assert.ok(sparseResult.missingEvidenceFields.includes('source_ip'));
    assert.match(sparseResult.whatHappened.join(' '), /unspecified source IP address/);
  });

  it('renders full-viewport AlertInvestigationWorkspace in Simple Explanation and Technical Details modes', () => {
    const alert = makeAuth002Alert();

    const simpleHtml = renderToStaticMarkup(
      React.createElement(AlertInvestigationWorkspace, {
        alertId: alert.id,
        initialAlert: alert,
        onClose: () => {},
        onEscalateToIncident: () => {},
      })
    );

    assert.ok(simpleHtml.includes('fixed inset-0'));
    assert.ok(!simpleHtml.includes('lg:left-64'));
    assert.ok(!simpleHtml.includes('backdrop-blur'));
    assert.ok(!simpleHtml.includes('#FACC15'));
    assert.ok(simpleHtml.includes('Back to Alerts'));
    assert.ok(simpleHtml.includes('Simple Explanation'));
    assert.ok(simpleHtml.includes('Technical Details'));
    assert.ok(simpleHtml.includes('Escalate to Incident'));
    assert.ok(simpleHtml.includes('id="alert-panel-simple"'));
    assert.ok(simpleHtml.includes('What happened?'));
    assert.ok(simpleHtml.includes('Why does it matter?'));
    assert.ok(simpleHtml.includes('Recommended action'));
    assert.ok(simpleHtml.includes('Prevention'));
    assert.ok(simpleHtml.includes('198.51.100.12'));

    const technicalHtml = renderToStaticMarkup(
      React.createElement(AlertInvestigationWorkspace, {
        alertId: alert.id,
        initialAlert: alert,
        initialTab: 'technical',
        onClose: () => {},
        onEscalateToIncident: () => {},
      })
    );

    assert.ok(technicalHtml.includes('id="alert-panel-technical"'));
    assert.ok(technicalHtml.includes('Technical Details &amp; Detection Evidence'));
    assert.ok(technicalHtml.includes('Deduplication Fingerprint (SHA-256)'));
    assert.ok(technicalHtml.includes('b'.repeat(64)));
    assert.ok(technicalHtml.includes('Correlated Event IDs (3)'));
    assert.ok(technicalHtml.includes('EVT-99'));
    assert.ok(technicalHtml.includes('Raw Evidence JSON'));

    const alertsViewHtml = renderToStaticMarkup(
      React.createElement(AlertsView, {
        alerts: [alert],
        totalAlerts: 1,
        loading: false,
        error: null,
        severityFilter: 'all',
        statusFilter: 'all',
        onSeverityFilterChange: () => {},
        onStatusFilterChange: () => {},
        page: 0,
        pageSize: 20,
        onPageChange: () => {},
        selectedAlertId: alert.id,
        onSelectAlertId: () => {},
        onRefresh: () => {},
        onRunDetection: async () => {},
        runningDetection: false,
        onEscalateToIncident: () => {},
      })
    );
    assert.ok(alertsViewHtml.includes('fixed inset-0'));
    assert.ok(alertsViewHtml.includes('Back to Alerts'));
  });

  it('unifies Event, Alert, and Incident investigation workspaces on the full-viewport shell without sidebar offsets', () => {
    const event: SecurityEvent = {
      id: 'evt-shell-1',
      event_type: 'authentication',
      timestamp: '2026-12-02T10:15:30.000Z',
      source_ip: '203.0.113.10',
      username: 'analyst',
      outcome: 'success',
      asset_id: 'web-01',
      metadata: {
        raw_message: 'Accepted publickey for analyst',
      },
      created_at: '2026-12-02T10:15:31.000Z',
    };
    const incident: Incident = {
      id: 'INC-SHELL-1',
      title: 'Unified shell verification incident',
      description: 'Verifies unified portal shell rendering.',
      severity: 'medium',
      status: 'open',
      assignee: null,
      alert_ids: [],
      timeline: [],
      notes: [],
      created_at: '2026-12-02T10:15:30.000Z',
      updated_at: '2026-12-02T10:15:30.000Z',
    };

    const eventHtml = renderToStaticMarkup(
      React.createElement(SecurityEventInvestigationWorkspace, {
        eventId: event.id,
        initialEvent: event,
        onClose: () => {},
      })
    );
    const incidentHtml = renderToStaticMarkup(
      React.createElement(IncidentInvestigationWorkspace, {
        incidentId: incident.id,
        initialIncident: incident,
        onClose: () => {},
      })
    );

    for (const html of [eventHtml, incidentHtml]) {
      assert.ok(html.includes('fixed inset-0'));
      assert.ok(!html.includes('lg:left-64'));
      assert.ok(!html.includes('backdrop-blur'));
      assert.ok(!html.includes('#FACC15'));
    }
  });
});
