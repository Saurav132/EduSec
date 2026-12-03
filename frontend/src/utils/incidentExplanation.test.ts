// @ts-ignore
import { describe, it } from 'node:test';
// @ts-ignore
import assert from 'node:assert';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Alert, Incident, SecurityEvent } from '../types/index.ts';
import {
  INCIDENT_EXPLANATION_TEMPLATES,
  buildIncidentExplanation,
  extractIncidentEvidence,
} from './incidentExplanation.ts';
import { IncidentExplanationSection } from '../components/incidents/IncidentExplanationSection.tsx';
import { IncidentInvestigationWorkspace } from '../components/incidents/IncidentInvestigationWorkspace.tsx';
import { SupportingEventsSection } from '../components/incidents/SupportingEventsSection.tsx';

function makeBaseIncident(overrides: Partial<Incident> = {}): Incident {
  return {
    id: 'INC-2026-100',
    title: 'Test Incident',
    description: 'Test incident description for unit testing.',
    severity: 'high',
    status: 'open',
    alert_ids: ['alert-1'],
    notes: [],
    timeline: [
      {
        id: 'tl-1',
        incident_id: 'INC-2026-100',
        timestamp: '2026-10-15T04:22:00.000Z',
        action: 'Incident Created',
        actor: 'SOC Analyst',
        details: 'Created from alert-1',
      },
    ],
    assignee: 'SOC Lead',
    created_at: '2026-10-15T04:22:00.000Z',
    updated_at: '2026-10-15T04:22:00.000Z',
    ...overrides,
  };
}

function makeAuth001Alert(overrides: Partial<Alert> = {}): Alert {
  return {
    id: 'alert-auth-001',
    rule_id: 'NG-AUTH-001',
    title: 'Brute-Force Alert: 7 failed logins from 192.168.1.105',
    description: 'Observed 7 failed authentication attempts from IP 192.168.1.105 within 300 seconds (threshold: 5).',
    severity: 'high',
    related_event_ids: ['ev-1', 'ev-2', 'ev-3', 'ev-4', 'ev-5', 'ev-6', 'ev-7'],
    evidence: {
      rule_id: 'NG-AUTH-001',
      source_ip: '192.168.1.105',
      failed_attempts_count: 7,
      threshold: 5,
      window_seconds: 300,
      window_start: '2026-10-15T04:18:00.000Z',
      window_end: '2026-10-15T04:21:30.000Z',
      targeted_usernames: ['victim_admin'],
      supporting_event_ids: ['ev-1', 'ev-2', 'ev-3', 'ev-4', 'ev-5', 'ev-6', 'ev-7'],
    },
    fingerprint: 'fp-001',
    status: 'open',
    created_at: '2026-10-15T04:22:00.000Z',
    ...overrides,
  };
}

function makeAuth002Alert(overrides: Partial<Alert> = {}): Alert {
  return {
    id: 'alert-auth-002',
    rule_id: 'NG-AUTH-002',
    title: 'Potential Compromise: Successful login after 5 failures from 192.168.1.105',
    description: "Observed a successful authentication for 'victim_admin' from IP 192.168.1.105 immediately following 5 failed login attempts within the preceding 300 seconds.",
    severity: 'high',
    related_event_ids: ['ev-8', 'ev-1', 'ev-2', 'ev-3', 'ev-4', 'ev-5'],
    evidence: {
      rule_id: 'NG-AUTH-002',
      source_ip: '192.168.1.105',
      successful_event_id: 'ev-8',
      successful_timestamp: '2026-10-15T04:25:00.000Z',
      successful_username: 'victim_admin',
      preceding_failed_count: 5,
      threshold: 5,
      window_seconds: 300,
      window_start: '2026-10-15T04:20:00.000Z',
      window_end: '2026-10-15T04:25:00.000Z',
      preceding_failed_event_ids: ['ev-1', 'ev-2', 'ev-3', 'ev-4', 'ev-5'],
      targeted_failed_usernames: ['victim_admin'],
    },
    fingerprint: 'fp-002',
    status: 'open',
    created_at: '2026-10-15T04:25:05.000Z',
    ...overrides,
  };
}

function makeSampleEvent(overrides: Partial<SecurityEvent> = {}): SecurityEvent {
  return {
    id: 'ev-1',
    event_type: 'authentication',
    timestamp: '2026-10-15T04:18:00.000Z',
    source_ip: '192.168.1.105',
    username: 'victim_admin',
    outcome: 'failure',
    asset_id: 'srv-auth-01',
    metadata: {},
    created_at: '2026-10-15T04:18:01.000Z',
    ...overrides,
  };
}

describe('EduSec Incident Explanation & Remediation Engine Tests', () => {
  it('defines deterministic templates for actual supported detection rules (NG-AUTH-001 and NG-AUTH-002)', () => {
    assert.deepStrictEqual(Object.keys(INCIDENT_EXPLANATION_TEMPLATES).sort(), [
      'NG-AUTH-001',
      'NG-AUTH-002',
    ]);
    for (const template of Object.values(INCIDENT_EXPLANATION_TEMPLATES)) {
      assert.ok(template.evidenceRequirements.requiredFields.length > 0);
      assert.ok(template.potentialImpact.distinctionNote.length > 0);
      assert.ok(template.recommendedRemediation.immediateActions.length > 0);
      assert.ok(template.recommendedRemediation.furtherInvestigation.length > 0);
      assert.ok(template.preventionGuidance.length > 0);
    }
  });

  it('builds plain-language explanation for NG-AUTH-001 using actual evidence without claiming compromise', () => {
    const alert = makeAuth001Alert();
    const incident = makeBaseIncident({ alert_ids: [alert.id] });
    const event = makeSampleEvent();

    const result = buildIncidentExplanation(incident, [alert], [event]);
    assert.strictEqual(result.status, 'supported');
    if (result.status !== 'supported') return;

    assert.strictEqual(result.ruleId, 'NG-AUTH-001');
    const summaryText = result.whatHappened.join(' ');
    assert.ok(summaryText.includes('7 failed login attempts'));
    assert.ok(summaryText.includes('192.168.1.105'));
    assert.ok(summaryText.includes('5 minutes'));
    assert.ok(summaryText.includes('"victim_admin"'));
    assert.ok(summaryText.includes('"srv-auth-01"'));

    // Distinguishes suspicious activity from confirmed compromise
    assert.ok(result.whyItMatters.distinctionNote.toLowerCase().includes('not a confirmed breach'));

    // Distinguishes immediate actions vs further investigation & avoids implying auto-remediation
    assert.ok(result.recommendedActions.automationDisclaimer.toLowerCase().includes('does not automatically'));
    assert.strictEqual(result.recommendedActions.immediateActions[0].step, 1);
    assert.strictEqual(result.recommendedActions.furtherInvestigation[0].step, 1);
  });

  it('builds plain-language explanation for NG-AUTH-002 and prioritizes it when combined with NG-AUTH-001', () => {
    const alert1 = makeAuth001Alert();
    const alert2 = makeAuth002Alert();
    const incident = makeBaseIncident({
      severity: 'critical',
      alert_ids: [alert1.id, alert2.id],
    });

    const result = buildIncidentExplanation(incident, [alert1, alert2], []);
    assert.strictEqual(result.status, 'supported');
    if (result.status !== 'supported') return;

    assert.strictEqual(result.ruleId, 'NG-AUTH-002');
    assert.deepStrictEqual(result.additionalRuleIds, ['NG-AUTH-001']);
    const summaryText = result.whatHappened.join(' ');
    assert.ok(summaryText.includes('5 failed login attempts'));
    assert.ok(summaryText.includes('192.168.1.105'));
    assert.ok(summaryText.includes('"victim_admin"'));
    assert.ok(summaryText.includes('15 Oct 2026, 09:55:00 IST'));
    assert.ok(result.whyItMatters.distinctionNote.toLowerCase().includes('not a confirmed compromise'));
    assert.strictEqual(result.extractedEvidence.detectionRules.length, 2);
  });

  it('returns honest fallback for unsupported detection types', () => {
    const unsupportedAlert: Alert = {
      id: 'alert-custom-1',
      rule_id: 'NG-NET-999',
      title: 'Experimental Network Anomaly',
      description: 'Unsupported future rule.',
      severity: 'medium',
      related_event_ids: ['ev-x'],
      evidence: { source_ip: '10.0.0.5' },
      fingerprint: null,
      status: 'open',
      created_at: '2026-10-15T05:00:00.000Z',
    };
    const incident = makeBaseIncident({ alert_ids: [unsupportedAlert.id] });

    const result = buildIncidentExplanation(incident, [unsupportedAlert], []);
    assert.strictEqual(result.status, 'fallback');
    if (result.status !== 'fallback') return;

    assert.strictEqual(result.fallbackReason, 'unsupported_rule');
    assert.deepStrictEqual(result.unsupportedRuleIds, ['NG-NET-999']);
    assert.ok(result.message.includes('NG-NET-999'));
  });

  it('returns honest fallback when evidence is missing or incomplete for a supported rule', () => {
    const incompleteAlert = makeAuth001Alert({
      related_event_ids: [],
      evidence: {
        rule_id: 'NG-AUTH-001',
        // source_ip and failed_attempts_count intentionally missing
      },
    });
    const incident = makeBaseIncident({ alert_ids: [incompleteAlert.id] });

    const result = buildIncidentExplanation(incident, [incompleteAlert], []);
    assert.strictEqual(result.status, 'fallback');
    if (result.status !== 'fallback') return;

    assert.strictEqual(result.fallbackReason, 'insufficient_evidence');
    assert.deepStrictEqual(result.missingEvidenceFields, [
      'source_ip',
      'failed_attempts_count',
    ]);
  });

  it('returns honest fallback when incident has no linked alerts or alerts could not be loaded', () => {
    const manualIncident = makeBaseIncident({ alert_ids: [] });
    const noAlertsResult = buildIncidentExplanation(manualIncident, [], []);
    assert.strictEqual(noAlertsResult.status, 'fallback');
    if (noAlertsResult.status === 'fallback') {
      assert.strictEqual(noAlertsResult.fallbackReason, 'no_linked_alerts');
    }

    const unreachableIncident = makeBaseIncident({ alert_ids: ['missing-alert-uuid'] });
    const unavailableResult = buildIncidentExplanation(unreachableIncident, [], [], {
      unavailableAlertIds: ['missing-alert-uuid'],
    });
    assert.strictEqual(unavailableResult.status, 'fallback');
    if (unavailableResult.status === 'fallback') {
      assert.strictEqual(unavailableResult.fallbackReason, 'alerts_unavailable');
      assert.deepStrictEqual(unavailableResult.unavailableAlertIds, ['missing-alert-uuid']);
    }
  });

  it('extracts only fields that actually exist in the data', () => {
    const alert = makeAuth001Alert({
      evidence: {
        rule_id: 'NG-AUTH-001',
        source_ip: '10.1.2.3',
        failed_attempts_count: 6,
      },
    });
    const incident = makeBaseIncident({ alert_ids: [alert.id] });

    const evidence = extractIncidentEvidence(incident, [alert], []);
    assert.deepStrictEqual(evidence.sourceIps, ['10.1.2.3']);
    assert.deepStrictEqual(evidence.usernames, []);
    assert.deepStrictEqual(evidence.hostnames, []);
    assert.strictEqual(evidence.failedAttemptsCount, 6);
    assert.strictEqual(evidence.precedingFailedCount, null);
  });

  it('renders Simple Explanation and Technical Details UI cleanly with only existing fields', () => {
    const alert = makeAuth001Alert({
      evidence: {
        rule_id: 'NG-AUTH-001',
        source_ip: '192.168.1.105',
        failed_attempts_count: 7,
        window_seconds: 300,
        window_start: '2026-10-15T04:18:00.000Z',
        window_end: '2026-10-15T04:21:30.000Z',
      },
    });
    const incident = makeBaseIncident({ alert_ids: [alert.id] });
    const explanation = buildIncidentExplanation(incident, [alert], []);

    const simpleHtml = renderToStaticMarkup(
      React.createElement(IncidentExplanationSection, {
        incident,
        explanation,
        alerts: [alert],
        unavailableAlertIds: [],
        loadingEvidence: false,
        viewMode: 'simple',
        onViewModeChange: () => {},
        onAddNote: async () => {},
        addingNote: false,
      })
    );
    assert.ok(simpleHtml.includes('What happened?'));
    assert.ok(simpleHtml.includes('Why does it matter?'));
    assert.ok(simpleHtml.includes('What is the potential impact?'));
    assert.ok(simpleHtml.includes('What should I do now?'));
    assert.ok(simpleHtml.includes('Immediate actions'));
    assert.ok(simpleHtml.includes('Further investigation'));
    assert.ok(simpleHtml.includes('How can I prevent this in the future?'));
    assert.ok(simpleHtml.includes('aria-selected="true"'));

    const technicalHtml = renderToStaticMarkup(
      React.createElement(IncidentExplanationSection, {
        incident,
        explanation,
        alerts: [alert],
        unavailableAlertIds: [],
        loadingEvidence: false,
        viewMode: 'technical',
        onViewModeChange: () => {},
        onAddNote: async () => {},
        addingNote: false,
      })
    );
    assert.ok(technicalHtml.includes('Source IP Addresses'));
    assert.ok(technicalHtml.includes('192.168.1.105'));
    assert.ok(technicalHtml.includes('NG-AUTH-001'));
    assert.ok(technicalHtml.includes('Related Alerts'));
    assert.ok(technicalHtml.includes('Incident Timeline'));
    assert.ok(!technicalHtml.includes('Hostnames / Assets'));
    assert.ok(!technicalHtml.includes('Usernames'));

    const unsupportedAlert: Alert = { ...alert, rule_id: 'NG-UNKNOWN-999' };
    const fallbackExp = buildIncidentExplanation(incident, [unsupportedAlert], []);
    const fallbackHtml = renderToStaticMarkup(
      React.createElement(IncidentExplanationSection, {
        incident,
        explanation: fallbackExp,
        alerts: [unsupportedAlert],
        unavailableAlertIds: [],
        loadingEvidence: false,
        viewMode: 'simple',
        onViewModeChange: () => {},
        onAddNote: async () => {},
        addingNote: false,
      })
    );
    assert.ok(fallbackHtml.includes('Unsupported Detection Type'));
  });

  it('renders full-screen IncidentInvestigationWorkspace and SupportingEventsSection without inventing missing fields', () => {
    const incidentA = makeBaseIncident({
      id: 'INC-2026-201',
      title: 'Brute-force test case A',
      alert_ids: [],
      notes: [
        {
          id: 'note-1',
          incident_id: 'INC-2026-201',
          author: 'SOC Analyst',
          content: 'Initial note saved on case A',
          created_at: '2026-10-15T04:30:00.000Z',
        },
      ],
    });

    const workspaceHtml = renderToStaticMarkup(
      React.createElement(IncidentInvestigationWorkspace, {
        incidentId: incidentA.id,
        initialIncident: incidentA,
        onClose: () => {},
      })
    );

    assert.ok(workspaceHtml.includes('lg:left-64'));
    assert.ok(!workspaceHtml.includes('fixed inset-0'));
    assert.ok(workspaceHtml.includes('Back to Incidents'));
    assert.ok(workspaceHtml.includes('INC-2026-201'));
    assert.ok(workspaceHtml.includes('Brute-force test case A'));
    assert.ok(workspaceHtml.includes('Simple Explanation'));
    assert.ok(workspaceHtml.includes('Technical Details'));
    assert.ok(workspaceHtml.includes('Linked Alerts'));
    assert.ok(workspaceHtml.includes('Supporting Events'));
    assert.ok(workspaceHtml.includes('Incident Timeline'));
    assert.ok(workspaceHtml.includes('Analyst Notes'));
    assert.ok(workspaceHtml.includes('Initial note saved on case A'));
    // Must not invent Affected Asset or Source IP when no alerts/events exist
    assert.ok(!workspaceHtml.includes('Affected Asset'));
    assert.ok(!workspaceHtml.includes('Source IP'));

    const incidentB = makeBaseIncident({
      id: 'INC-2026-202',
      title: 'Separate incident case B',
      alert_ids: [],
    });
    const workspaceBHtml = renderToStaticMarkup(
      React.createElement(IncidentInvestigationWorkspace, {
        incidentId: incidentB.id,
        initialIncident: incidentB,
        onClose: () => {},
      })
    );
    assert.ok(workspaceBHtml.includes('INC-2026-202'));
    assert.ok(workspaceBHtml.includes('Separate incident case B'));
    assert.ok(!workspaceBHtml.includes('INC-2026-201'));

    const sampleEvent = makeSampleEvent({ asset_id: 'campus-ssh-02', source_ip: '203.0.113.45' });
    const eventsHtml = renderToStaticMarkup(
      React.createElement(SupportingEventsSection, {
        events: [sampleEvent],
        totalCorrelatedEventIdsCount: 1,
        loading: false,
      })
    );
    assert.ok(eventsHtml.includes('203.0.113.45'));
    assert.ok(eventsHtml.includes('campus-ssh-02'));
    assert.ok(eventsHtml.includes('victim_admin'));
    assert.ok(eventsHtml.includes('Failure'));
  });
});
