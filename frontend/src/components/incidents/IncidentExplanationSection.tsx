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
      {/* Header + Accessible Segmented Control */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h4 className="text-xs font-bold text-[#18181B] uppercase tracking-wider">
            Incident Explanation &amp; Response Guide
          </h4>
          <p className="mt-0.5 text-[11px] text-[#71717A]">
            {viewMode === 'simple'
              ? 'Plain-language summary, impact context, and manual response steps'
              : 'Underlying detection rules, telemetry fields, linked alerts, and timeline'}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Incident detail view mode"
          className="inline-flex w-full rounded-lg border border-[#E4E4E7] bg-zinc-100 p-1 sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            id="tab-simple-explanation"
            aria-selected={viewMode === 'simple'}
            aria-controls="panel-simple-explanation"
            onClick={() => onViewModeChange('simple')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition sm:flex-initial ${
              viewMode === 'simple'
                ? 'border border-[#FDE68A] bg-[#FEF3C7] text-[#18181B] shadow-xs'
                : 'text-[#71717A] hover:text-[#18181B]'
            }`}
          >
            <BookOpen
              className={`h-3.5 w-3.5 ${
                viewMode === 'simple' ? 'text-[#A16207]' : 'text-[#71717A]'
              }`}
            />
            <span>Simple Explanation</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-technical-details"
            aria-selected={viewMode === 'technical'}
            aria-controls="panel-technical-details"
            onClick={() => onViewModeChange('technical')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition sm:flex-initial ${
              viewMode === 'technical'
                ? 'border border-[#FDE68A] bg-[#FEF3C7] text-[#18181B] shadow-xs'
                : 'text-[#71717A] hover:text-[#18181B]'
            }`}
          >
            <Code2
              className={`h-3.5 w-3.5 ${
                viewMode === 'technical' ? 'text-[#A16207]' : 'text-[#71717A]'
              }`}
            />
            <span>Technical Details</span>
          </button>
        </div>
      </div>

      {/* Loading indicator while linked alerts & supporting events resolve */}
      {loadingEvidence && (
        <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-xs space-y-2.5">
          <div className="h-4 w-1/3 animate-pulse rounded bg-zinc-200" />
          <div className="h-16 animate-pulse rounded-lg bg-zinc-100" />
        </div>
      )}

      {/* SIMPLE EXPLANATION VIEW (Default) */}
      {!loadingEvidence && viewMode === 'simple' && (
        <div
          id="panel-simple-explanation"
          role="tabpanel"
          aria-labelledby="tab-simple-explanation"
          className="space-y-4"
        >
          {explanation.status === 'fallback' ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-5 shadow-xs space-y-3">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-300 bg-white text-[#A16207]">
                  <Info className="h-4 w-4" />
                </div>
                <div className="space-y-1">
                  <h5 className="text-sm font-bold text-[#18181B]">{explanation.headline}</h5>
                  <p className="text-xs text-[#18181B] leading-relaxed">{explanation.message}</p>
                </div>
              </div>

              {explanation.guidance.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-white p-3.5 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                    What you can check next
                  </div>
                  <ol className="space-y-1.5 text-xs text-[#18181B]">
                    {explanation.guidance.map((step, index) => (
                      <li key={step} className="flex items-start gap-2 leading-relaxed">
                        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#FEF3C7] text-[10px] font-bold text-[#A16207]">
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
                  className="inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:border-[#FACC15] hover:bg-[#FEF3C7] transition"
                >
                  <span>Inspect Technical Details</span>
                  <ChevronRight className="h-3.5 w-3.5 text-[#A16207]" />
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Plain Title Banner */}
              <div className="rounded-xl border border-[#FDE68A] bg-[#FEF3C7]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#A16207]">
                    Detected Pattern
                  </span>
                  <h5 className="text-sm font-bold text-[#18181B]">{explanation.plainTitle}</h5>
                </div>
                <span className="rounded-md border border-[#FDE68A] bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#A16207]">
                  {explanation.ruleId}
                </span>
              </div>

              {/* 1. What happened? */}
              <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-xs space-y-2.5">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-md border border-[#FDE68A] bg-[#FEF3C7] text-[#A16207]">
                    <HelpCircle className="h-4 w-4" />
                  </div>
                  <h5 className="text-xs font-bold text-[#18181B]">What happened?</h5>
                </div>
                <div className="space-y-2 text-xs text-[#18181B] leading-relaxed">
                  {explanation.whatHappened.map((paragraph, idx) => (
                    <p key={idx}>{paragraph}</p>
                  ))}
                </div>
              </div>

              {/* 2. Why does it matter? */}
              <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-xs space-y-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-md border border-orange-200 bg-orange-50 text-orange-700">
                    <AlertTriangle className="h-4 w-4" />
                  </div>
                  <h5 className="text-xs font-bold text-[#18181B]">Why does it matter?</h5>
                </div>

                <p className="text-xs text-[#18181B] leading-relaxed">
                  {explanation.whyItMatters.overview}
                </p>

                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-[#18181B] leading-relaxed">
                  {explanation.whyItMatters.distinctionNote}
                </div>

                {explanation.whyItMatters.implications.length > 0 && (
                  <ul className="space-y-1.5 pl-4 text-xs text-[#71717A] list-disc">
                    {explanation.whyItMatters.implications.map((item) => (
                      <li key={item} className="leading-relaxed">
                        <span className="text-[#18181B]">{item}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* 3. Recommended actions */}
              <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-xs space-y-3.5">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-md border border-[#FDE68A] bg-[#FEF3C7] text-[#A16207]">
                    <CheckSquare className="h-4 w-4" />
                  </div>
                  <h5 className="text-xs font-bold text-[#18181B]">Recommended actions</h5>
                </div>

                <div className="flex items-start gap-2 rounded-lg border border-[#E4E4E7] bg-zinc-50 p-2.5 text-[11px] text-[#71717A]">
                  <Info className="h-3.5 w-3.5 shrink-0 text-[#A16207] mt-0.5" />
                  <span>{explanation.recommendedActions.automationDisclaimer}</span>
                </div>

                {/* Immediate actions */}
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-orange-700">
                    <span>Immediate actions</span>
                  </div>
                  <ol className="space-y-2">
                    {explanation.recommendedActions.immediateActions.map((action) => (
                      <li
                        key={action.step}
                        className="flex items-start gap-2.5 rounded-lg border border-[#E4E4E7] bg-zinc-50/50 p-3"
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#EAB308] bg-[#FACC15] text-[11px] font-bold text-[#18181B]">
                          {action.step}
                        </span>
                        <div className="text-xs leading-relaxed">
                          <div className="font-semibold text-[#18181B]">{action.title}</div>
                          <p className="mt-0.5 text-[#71717A]">{action.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Further investigation */}
                <div className="space-y-2 pt-1">
                  <div className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700">
                    <Search className="h-3 w-3" />
                    <span>Further investigation</span>
                  </div>
                  <ol className="space-y-2">
                    {explanation.recommendedActions.furtherInvestigation.map((action) => (
                      <li
                        key={action.step}
                        className="flex items-start gap-2.5 rounded-lg border border-[#E4E4E7] bg-white p-3"
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-[11px] font-bold text-blue-700">
                          {action.step}
                        </span>
                        <div className="text-xs leading-relaxed">
                          <div className="font-semibold text-[#18181B]">{action.title}</div>
                          <p className="mt-0.5 text-[#71717A]">{action.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>

              {/* 4. Prevention tips */}
              <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-xs space-y-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-[#15803D]">
                    <ShieldCheck className="h-4 w-4" />
                  </div>
                  <h5 className="text-xs font-bold text-[#18181B]">Prevention tips</h5>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {explanation.preventionTips.map((tip) => (
                    <div
                      key={tip.title}
                      className="rounded-lg border border-[#E4E4E7] bg-zinc-50/60 p-3 space-y-1"
                    >
                      <div className="text-xs font-semibold text-[#18181B]">{tip.title}</div>
                      <p className="text-[11px] text-[#71717A] leading-relaxed">{tip.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              {explanation.additionalRuleIds.length > 0 && (
                <div className="flex items-center justify-between rounded-lg border border-[#E4E4E7] bg-white px-3.5 py-2.5 text-[11px] text-[#71717A]">
                  <span>
                    Additional linked detection rule(s):{' '}
                    <span className="font-mono font-semibold text-[#18181B]">
                      {explanation.additionalRuleIds.join(', ')}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onViewModeChange('technical')}
                    className="font-semibold text-[#A16207] hover:underline"
                  >
                    View all alerts
                  </button>
                </div>
              )}
            </>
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
          <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                <Layers className="h-3.5 w-3.5 text-[#A16207]" />
                <span>Technical Evidence Summary</span>
              </div>
              {extractedEvidence.detectionRules.length > 0 && (
                <span className="text-[11px] text-[#71717A]">
                  {extractedEvidence.loadedAlertsCount} alert(s) analyzed
                </span>
              )}
            </div>

            {!hasAnyExtractedEvidence ? (
              <div className="rounded-lg border border-dashed border-[#E4E4E7] bg-zinc-50/60 p-4 text-xs text-[#71717A]">
                No structured detection evidence fields are available on this incident yet.
              </div>
            ) : (
              <div className="space-y-3">
                {/* Key Telemetry Fields Grid (renders only populated fields) */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {extractedEvidence.sourceIps.length > 0 && (
                    <div className="rounded-lg border border-[#E4E4E7] bg-zinc-50/70 p-3">
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                        <Globe className="h-3 w-3 text-[#A16207]" />
                        <span>Source IP Addresses</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {extractedEvidence.sourceIps.map((ip) => (
                          <span
                            key={ip}
                            className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#A16207]"
                          >
                            {ip}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {extractedEvidence.usernames.length > 0 && (
                    <div className="rounded-lg border border-[#E4E4E7] bg-zinc-50/70 p-3">
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                        <User className="h-3 w-3 text-[#A16207]" />
                        <span>Usernames</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {extractedEvidence.usernames.map((uname) => (
                          <span
                            key={uname}
                            className="rounded-md border border-[#E4E4E7] bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#18181B]"
                          >
                            {uname}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {extractedEvidence.hostnames.length > 0 && (
                    <div className="rounded-lg border border-[#E4E4E7] bg-zinc-50/70 p-3">
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                        <Monitor className="h-3 w-3 text-[#A16207]" />
                        <span>Hostnames / Assets</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {extractedEvidence.hostnames.map((host) => (
                          <span
                            key={host}
                            className="rounded-md border border-[#E4E4E7] bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-[#18181B]"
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
                    <div className="rounded-lg border border-[#E4E4E7] bg-zinc-50/70 p-3">
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                        <Activity className="h-3 w-3 text-[#A16207]" />
                        <span>Event Counts &amp; Window</span>
                      </div>
                      <div className="mt-1.5 space-y-1 font-mono text-[11px] text-[#18181B]">
                        {extractedEvidence.failedAttemptsCount !== null && (
                          <div>
                            Failed Attempts:{' '}
                            <span className="font-bold">{extractedEvidence.failedAttemptsCount}</span>
                          </div>
                        )}
                        {extractedEvidence.precedingFailedCount !== null && (
                          <div>
                            Preceding Failures:{' '}
                            <span className="font-bold">
                              {extractedEvidence.precedingFailedCount}
                            </span>
                          </div>
                        )}
                        {extractedEvidence.correlatedEventIds.length > 0 && (
                          <div>
                            Correlated Events:{' '}
                            <span className="font-bold">
                              {extractedEvidence.correlatedEventIds.length}
                            </span>
                          </div>
                        )}
                        {extractedEvidence.windowSeconds !== null && (
                          <div>
                            Window:{' '}
                            <span className="font-bold">{extractedEvidence.windowSeconds}s</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Detection Rules & Alert Severity */}
                {extractedEvidence.detectionRules.length > 0 && (
                  <div className="rounded-lg border border-[#E4E4E7] bg-zinc-50/70 p-3 space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                      Detection Rules &amp; Alert Severity
                    </div>
                    <div className="space-y-2">
                      {extractedEvidence.detectionRules.map((rule) => (
                        <div
                          key={rule.alertId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E4E4E7] bg-white px-3 py-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#18181B]">
                              {rule.ruleId}
                            </span>
                            <span className="font-medium text-[#18181B] truncate">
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
                  <div className="rounded-lg border border-[#E4E4E7] bg-zinc-50/70 p-3 space-y-2">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
                      <Clock className="h-3 w-3 text-[#A16207]" />
                      <span>Event &amp; Detection Timestamps</span>
                    </div>
                    <div className="divide-y divide-[#E4E4E7] rounded-md border border-[#E4E4E7] bg-white">
                      {extractedEvidence.eventTimestamps.map((ts) => {
                        const utcStr =
                          parseDate(ts.iso)?.toUTCString().replace('GMT', 'UTC') || ts.iso;
                        return (
                          <div
                            key={`${ts.label}-${ts.iso}`}
                            className="flex flex-col gap-0.5 px-3 py-2 text-[11px] sm:flex-row sm:items-center sm:justify-between"
                          >
                            <span className="font-medium text-[#71717A]">{ts.label}</span>
                            <div className="font-mono text-[#18181B]" title={`UTC: ${utcStr}`}>
                              <span>{ts.istFormatted}</span>
                              <span className="ml-2 text-[10px] text-[#71717A]">({utcStr})</span>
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

          {/* Related Alerts */}
          <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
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
          <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-xs space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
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
        </div>
      )}

      {/* Keep Timeline & Notes accessible in Simple view via an optional collapsible card */}
      {!loadingEvidence && viewMode === 'simple' && (
        <details className="group rounded-xl border border-[#E4E4E7] bg-white shadow-xs">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-xs font-semibold text-[#18181B] hover:bg-zinc-50 rounded-xl">
            <span className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 text-[#A16207]" />
              <span>
                Incident Activity &amp; Analyst Notes ({incident.timeline?.length || 0} events,{' '}
                {incident.notes?.length || 0} notes)
              </span>
            </span>
            <span className="text-[11px] font-medium text-[#71717A] group-open:hidden">
              Expand
            </span>
            <span className="hidden text-[11px] font-medium text-[#71717A] group-open:inline">
              Collapse
            </span>
          </summary>
          <div className="border-t border-[#E4E4E7] p-4">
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
