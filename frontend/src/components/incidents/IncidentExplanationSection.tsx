import React from 'react';
import {
  BookOpen,
  Code2,
  HelpCircle,
  AlertTriangle,
  CheckSquare,
  ShieldCheck,
  Info,
  Globe,
  User,
  Monitor,
  Clock,
  Layers,
  Activity,
  ChevronRight,
  Search,
} from 'lucide-react';

import type {
  Alert,
  Incident,
} from '../../types';
import type { IncidentExplanationResult } from '../../utils/incidentExplanation';
import { SeverityBadge } from '../common/SeverityBadge';
import { LinkedAlertsSection } from './LinkedAlertsSection';
import { IncidentTimeline } from './IncidentTimeline';
import { parseDate } from '../../utils/dateUtils';

export type IncidentViewMode = 'simple' | 'technical';

interface IncidentExplanationSectionProps {
  incident: Incident;
  explanation: IncidentExplanationResult;
  alerts: Alert[];
  unavailableAlertIds: string[];
  loadingEvidence: boolean;
  viewMode: IncidentViewMode;
  onViewModeChange: (mode: IncidentViewMode) => void;
  onOpenAlertInTab?: (alertId: string) => void;
  onAddNote: (content: string, author: string) => Promise<void>;
  addingNote: boolean;
  draftNoteContent?: string;
  onDraftNoteContentChange?: (content: string) => void;
  embedEvidenceSections?: boolean;
}

export const IncidentExplanationSection: React.FC<IncidentExplanationSectionProps> = ({
  incident,
  explanation,
  alerts,
  unavailableAlertIds,
  loadingEvidence,
  viewMode,
  onViewModeChange,
  onOpenAlertInTab,
  onAddNote,
  addingNote,
  draftNoteContent,
  onDraftNoteContentChange,
  embedEvidenceSections = true,
}) => {
  const { extractedEvidence } = explanation;

  const hasAnyExtractedEvidence =
    extractedEvidence.sourceIps.length > 0 ||
    extractedEvidence.usernames.length > 0 ||
    extractedEvidence.hostnames.length > 0 ||
    extractedEvidence.detectionRules.length > 0 ||
    extractedEvidence.eventTimestamps.length > 0 ||
    extractedEvidence.failedAttemptsCount !== null ||
    extractedEvidence.precedingFailedCount !== null ||
    extractedEvidence.correlatedEventIds.length > 0;

  return (
    <section className="space-y-4" aria-label="Incident explanation and technical evidence">
      {/* Header + Accessible Segmented Control (clean bar, no heavy card wrapper) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
            Incident Explanation
          </h2>
          <p className="mt-0.5 text-[14px] text-[var(--edusec-text-secondary)]">
            {viewMode === 'simple'
              ? 'Plain-language guide to what happened, potential impact, and manual next steps'
              : 'Underlying detection rules, telemetry fields, and timestamps'}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Incident detail view mode"
          className="inline-flex w-full rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-0.5 sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            id="tab-simple-explanation"
            aria-selected={viewMode === 'simple'}
            aria-controls="panel-simple-explanation"
            onClick={() => onViewModeChange('simple')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-[3px] px-3.5 py-1.5 text-[14px] font-medium transition-colors sm:flex-initial cursor-pointer ${
              viewMode === 'simple'
                ? 'bg-[var(--edusec-accent)] text-[var(--edusec-accent-text)]'
                : 'text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)]'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            <span>Simple Explanation</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-technical-details"
            aria-selected={viewMode === 'technical'}
            aria-controls="panel-technical-details"
            onClick={() => onViewModeChange('technical')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-[3px] px-3.5 py-1.5 text-[14px] font-medium transition-colors sm:flex-initial cursor-pointer ${
              viewMode === 'technical'
                ? 'bg-[var(--edusec-accent)] text-[var(--edusec-accent-text)]'
                : 'text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)]'
            }`}
          >
            <Code2 className="h-4 w-4" />
            <span>Technical Details</span>
          </button>
        </div>
      </div>

      {/* Loading indicator while linked alerts & supporting events resolve */}
      {loadingEvidence && (
        <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-6 space-y-3">
          <div className="h-5 w-1/3 animate-pulse rounded bg-[var(--edusec-bg-secondary)]" />
          <div className="h-20 animate-pulse rounded bg-[var(--edusec-bg-secondary)]" />
        </div>
      )}

      {/* SIMPLE EXPLANATION VIEW (Default — cohesive, prominent, high-readability guide) */}
      {!loadingEvidence && viewMode === 'simple' && (
        <div
          id="panel-simple-explanation"
          role="tabpanel"
          aria-labelledby="tab-simple-explanation"
          className="space-y-4"
        >
          {explanation.status === 'fallback' ? (
            <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-6 space-y-4">
              <div className="flex items-start gap-3">
                <Info className="mt-0.5 h-5 w-5 shrink-0 text-[var(--edusec-text-secondary)]" />
                <div className="space-y-1.5">
                  <h3 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    {explanation.headline}
                  </h3>
                  <p className="text-[15px] text-[var(--edusec-text-primary)] leading-relaxed">
                    {explanation.message}
                  </p>
                </div>
              </div>

              {explanation.guidance.length > 0 && (
                <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-4 space-y-2.5">
                  <div className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                    What you can check next
                  </div>
                  <ol className="space-y-2 text-[15px] text-[var(--edusec-text-primary)]">
                    {explanation.guidance.map((step, index) => (
                      <li key={step} className="flex items-start gap-2.5 leading-relaxed">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] text-[13px] font-medium text-[var(--edusec-text-primary)]">
                          {index + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => onViewModeChange('technical')}
                  className="inline-flex h-9 items-center gap-1 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3.5 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors cursor-pointer"
                >
                  <span>Inspect Technical Details</span>
                  <ChevronRight className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] divide-y divide-[var(--edusec-border)]">
              {/* Guide Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--edusec-bg-secondary)] px-6 py-4 rounded-t-[6px]">
                <div className="space-y-0.5">
                  <span className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                    Plain-Language Summary
                  </span>
                  <h3 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    {explanation.plainTitle}
                  </h3>
                </div>
                <span className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2.5 py-1 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
                  {explanation.ruleId}
                </span>
              </div>

              {/* 1. What happened? */}
              <div className="p-6 sm:px-7 space-y-3">
                <div className="flex items-center gap-2">
                  <HelpCircle className="h-5 w-5 shrink-0 text-[var(--edusec-text-secondary)]" />
                  <h4 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    What happened?
                  </h4>
                </div>
                <div className="max-w-4xl space-y-2.5 text-[15px] text-[var(--edusec-text-primary)] leading-relaxed">
                  {explanation.whatHappened.map((paragraph, idx) => (
                    <p key={idx}>{paragraph}</p>
                  ))}
                </div>
              </div>

              {/* 2. Why does it matter? */}
              <div className="p-6 sm:px-7 space-y-3">
                <div className="flex items-center gap-2">
                  <Info className="h-5 w-5 shrink-0 text-[var(--edusec-text-secondary)]" />
                  <h4 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    Why does it matter?
                  </h4>
                </div>
                <div className="max-w-4xl rounded-r-[4px] border-l-2 border-[var(--edusec-text-primary)] bg-[var(--edusec-bg-secondary)] px-4 py-3 text-[15px] text-[var(--edusec-text-primary)] leading-relaxed">
                  {explanation.whyItMatters.distinctionNote}
                </div>
              </div>

              {/* 3. What is the potential impact? */}
              <div className="p-6 sm:px-7 space-y-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <h4 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    What is the potential impact?
                  </h4>
                </div>

                <p className="max-w-4xl text-[15px] text-[var(--edusec-text-primary)] leading-relaxed">
                  {explanation.whyItMatters.overview}
                </p>

                {explanation.whyItMatters.implications.length > 0 && (
                  <ul className="max-w-4xl space-y-2 pl-5 text-[15px] text-[var(--edusec-text-secondary)] list-disc">
                    {explanation.whyItMatters.implications.map((item) => (
                      <li key={item} className="leading-relaxed">
                        <span className="text-[var(--edusec-text-primary)]">{item}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* 4. What should I do now? */}
              <div className="p-6 sm:px-7 space-y-4">
                <div className="flex items-center gap-2">
                  <CheckSquare className="h-5 w-5 shrink-0 text-[var(--edusec-text-secondary)]" />
                  <h4 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    What should I do now?
                  </h4>
                </div>

                <p className="max-w-4xl rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-3.5 py-2.5 text-[14px] text-[var(--edusec-text-secondary)] leading-relaxed">
                  {explanation.recommendedActions.automationDisclaimer}
                </p>

                <div className="grid grid-cols-1 gap-6 pt-1 lg:grid-cols-2">
                  {/* Immediate actions */}
                  <div className="space-y-3">
                    <div className="inline-flex items-center gap-1.5 rounded-[4px] border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 px-2.5 py-1 text-[13px] font-medium uppercase tracking-wider text-orange-800 dark:text-orange-300">
                      <span>Immediate actions</span>
                    </div>
                    <ol className="space-y-3">
                      {explanation.recommendedActions.immediateActions.map((action) => (
                        <li
                          key={action.step}
                          className="flex items-start gap-3 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-3.5"
                        >
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--edusec-accent)] text-[13px] font-medium text-[var(--edusec-accent-text)]">
                            {action.step}
                          </span>
                          <div className="space-y-1 text-[15px] leading-relaxed">
                            <div className="font-medium text-[var(--edusec-text-primary)]">
                              {action.title}
                            </div>
                            <p className="text-[14px] text-[var(--edusec-text-secondary)] leading-relaxed">
                              {action.detail}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>

                  {/* Further investigation */}
                  <div className="space-y-3">
                    <div className="inline-flex items-center gap-1.5 rounded-[4px] border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1 text-[13px] font-medium uppercase tracking-wider text-blue-800 dark:text-blue-300">
                      <Search className="h-3.5 w-3.5" />
                      <span>Further investigation</span>
                    </div>
                    <ol className="space-y-3">
                      {explanation.recommendedActions.furtherInvestigation.map((action) => (
                        <li
                          key={action.step}
                          className="flex items-start gap-3 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-3.5"
                        >
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-[13px] font-medium text-blue-800 dark:text-blue-300">
                            {action.step}
                          </span>
                          <div className="space-y-1 text-[15px] leading-relaxed">
                            <div className="font-medium text-[var(--edusec-text-primary)]">
                              {action.title}
                            </div>
                            <p className="text-[14px] text-[var(--edusec-text-secondary)] leading-relaxed">
                              {action.detail}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              </div>

              {/* 5. How can I prevent this in the future? */}
              <div className="p-6 sm:px-7 space-y-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <h4 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    How can I prevent this in the future?
                  </h4>
                </div>
                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                  {explanation.preventionTips.map((tip) => (
                    <div
                      key={tip.title}
                      className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-4 space-y-1.5"
                    >
                      <div className="text-[15px] font-medium text-[var(--edusec-text-primary)]">
                        {tip.title}
                      </div>
                      <p className="text-[14px] text-[var(--edusec-text-secondary)] leading-relaxed">
                        {tip.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {explanation.additionalRuleIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--edusec-bg-secondary)] px-6 py-3.5 text-[14px] text-[var(--edusec-text-secondary)] rounded-b-[6px]">
                  <span>
                    Additional linked detection rule(s):{' '}
                    <span className="font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
                      {explanation.additionalRuleIds.join(', ')}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onViewModeChange('technical')}
                    className="font-medium text-[var(--edusec-text-primary)] underline-offset-4 hover:underline cursor-pointer"
                  >
                    Inspect in Technical Details
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TECHNICAL DETAILS VIEW */}
      {!loadingEvidence && viewMode === 'technical' && (
        <div
          id="panel-technical-details"
          role="tabpanel"
          aria-labelledby="tab-technical-details"
          className="space-y-4"
        >
          {/* Extracted Technical Evidence (only existing fields) */}
          <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                <Layers className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
                <span>Technical Evidence Summary</span>
              </div>
              {extractedEvidence.detectionRules.length > 0 && (
                <span className="text-[13px] text-[var(--edusec-text-secondary)]">
                  {extractedEvidence.loadedAlertsCount} alert(s) analyzed
                </span>
              )}
            </div>

            {!hasAnyExtractedEvidence ? (
              <div className="rounded-[4px] border border-dashed border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-4 text-[14px] text-[var(--edusec-text-secondary)]">
                No structured detection evidence fields are available on this incident yet.
              </div>
            ) : (
              <div className="space-y-3">
                {/* Key Telemetry Fields Grid (renders only populated fields) */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {extractedEvidence.sourceIps.length > 0 && (
                    <div className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-3.5">
                      <div className="flex items-center gap-1.5 text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                        <Globe className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                        <span>Source IP Addresses</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {extractedEvidence.sourceIps.map((ip) => (
                          <span
                            key={ip}
                            className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2.5 py-0.5 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]"
                          >
                            {ip}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {extractedEvidence.usernames.length > 0 && (
                    <div className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-3.5">
                      <div className="flex items-center gap-1.5 text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                        <User className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                        <span>Usernames</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {extractedEvidence.usernames.map((uname) => (
                          <span
                            key={uname}
                            className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2.5 py-0.5 text-[14px] font-medium text-[var(--edusec-text-primary)]"
                          >
                            {uname}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {extractedEvidence.hostnames.length > 0 && (
                    <div className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-3.5">
                      <div className="flex items-center gap-1.5 text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                        <Monitor className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                        <span>Hostnames / Assets</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {extractedEvidence.hostnames.map((host) => (
                          <span
                            key={host}
                            className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2.5 py-0.5 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]"
                          >
                            {host}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {(extractedEvidence.failedAttemptsCount !== null ||
                    extractedEvidence.precedingFailedCount !== null ||
                    extractedEvidence.correlatedEventIds.length > 0 ||
                    extractedEvidence.windowSeconds !== null) && (
                    <div className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-3.5">
                      <div className="flex items-center gap-1.5 text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                        <Activity className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                        <span>Event Counts &amp; Window</span>
                      </div>
                      <div className="mt-2 space-y-1 text-[14px] text-[var(--edusec-text-primary)] tabular-nums">
                        {extractedEvidence.failedAttemptsCount !== null && (
                          <div>
                            Failed Attempts:{' '}
                            <span className="font-semibold">
                              {extractedEvidence.failedAttemptsCount}
                            </span>
                          </div>
                        )}
                        {extractedEvidence.precedingFailedCount !== null && (
                          <div>
                            Preceding Failures:{' '}
                            <span className="font-semibold">
                              {extractedEvidence.precedingFailedCount}
                            </span>
                          </div>
                        )}
                        {extractedEvidence.correlatedEventIds.length > 0 && (
                          <div>
                            Correlated Events:{' '}
                            <span className="font-semibold">
                              {extractedEvidence.correlatedEventIds.length}
                            </span>
                          </div>
                        )}
                        {extractedEvidence.windowSeconds !== null && (
                          <div>
                            Window:{' '}
                            <span className="font-semibold">
                              {extractedEvidence.windowSeconds}s
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Detection Rules & Alert Severity */}
                {extractedEvidence.detectionRules.length > 0 && (
                  <div className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-3.5 space-y-2">
                    <div className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                      Detection Rules &amp; Alert Severity
                    </div>
                    <div className="space-y-2">
                      {extractedEvidence.detectionRules.map((rule) => (
                        <div
                          key={rule.alertId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 py-2 text-[14px]"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2 py-0.5 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
                              {rule.ruleId}
                            </span>
                            <span className="font-medium text-[var(--edusec-text-primary)] truncate">
                              {rule.ruleName}
                            </span>
                          </div>
                          <SeverityBadge severity={rule.severity} size="sm" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Event & Detection Timestamps */}
                {extractedEvidence.eventTimestamps.length > 0 && (
                  <div className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-3.5 space-y-2">
                    <div className="flex items-center gap-1.5 text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                      <Clock className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                      <span>Event &amp; Detection Timestamps</span>
                    </div>
                    <div className="divide-y divide-[var(--edusec-border)] rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
                      {extractedEvidence.eventTimestamps.map((ts) => {
                        const utcStr =
                          parseDate(ts.iso)?.toUTCString().replace('GMT', 'UTC') || ts.iso;
                        return (
                          <div
                            key={`${ts.label}-${ts.iso}`}
                            className="flex flex-col gap-0.5 px-3 py-2 text-[13px] sm:flex-row sm:items-center sm:justify-between"
                          >
                            <span className="font-medium text-[var(--edusec-text-secondary)]">
                              {ts.label}
                            </span>
                            <div
                              className="font-mono text-[var(--edusec-text-primary)]"
                              title={`UTC: ${utcStr}`}
                            >
                              <span>{ts.istFormatted}</span>
                              <span className="ml-2 text-[13px] text-[var(--edusec-text-secondary)]">
                                ({utcStr})
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {embedEvidenceSections && (
            <>
              {/* Related Alerts */}
              <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                    Related Alerts ({incident.alert_ids.length})
                  </span>
                </div>
                <LinkedAlertsSection
                  alertIds={incident.alert_ids}
                  preloadedAlerts={alerts}
                  unavailableAlertIds={unavailableAlertIds}
                  loadingOverride={loadingEvidence}
                  onOpenAlertInTab={onOpenAlertInTab}
                />
              </div>

              {/* Incident Timeline & Notes */}
              <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-4 space-y-3">
                <div className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                  Incident Timeline &amp; Analyst Notes
                </div>
                <IncidentTimeline
                  timeline={incident.timeline || []}
                  notes={incident.notes || []}
                  onAddNote={onAddNote}
                  addingNote={addingNote}
                  draftNoteContent={draftNoteContent}
                  onDraftNoteContentChange={onDraftNoteContentChange}
                />
              </div>
            </>
          )}
        </div>
      )}

      {/* Keep Timeline & Notes accessible in Simple view when embedded */}
      {embedEvidenceSections && !loadingEvidence && viewMode === 'simple' && (
        <details className="group rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] rounded-[6px]">
            <span className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
              <span>
                Incident Activity &amp; Analyst Notes ({incident.timeline?.length || 0} events,{' '}
                {incident.notes?.length || 0} notes)
              </span>
            </span>
            <span className="text-[13px] font-medium text-[var(--edusec-text-secondary)] group-open:hidden">
              Expand
            </span>
            <span className="hidden text-[13px] font-medium text-[var(--edusec-text-secondary)] group-open:inline">
              Collapse
            </span>
          </summary>
          <div className="border-t border-[var(--edusec-border)] p-4">
            <IncidentTimeline
              timeline={incident.timeline || []}
              notes={incident.notes || []}
              onAddNote={onAddNote}
              addingNote={addingNote}
              draftNoteContent={draftNoteContent}
              onDraftNoteContentChange={onDraftNoteContentChange}
            />
          </div>
        </details>
      )}
    </section>
  );
};
