import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckSquare,
  Clock,
  Code2,
  Copy,
  HelpCircle,
  Info,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';

import type { SecurityEvent } from '../../types';
import { apiClient } from '../../api/client';
import { OutcomeBadge } from '../common/OutcomeBadge';
import { buildSecurityEventExplanation } from '../../utils/eventExplanation';

export type EventViewMode = 'simple' | 'technical';

interface SecurityEventInvestigationWorkspaceProps {
  eventId: string | null;
  initialEvent?: SecurityEvent | null;
  initialViewMode?: EventViewMode;
  onClose: () => void;
}

export const SecurityEventInvestigationWorkspace: React.FC<
  SecurityEventInvestigationWorkspaceProps
> = ({
  eventId,
  initialEvent = null,
  initialViewMode = 'simple',
  onClose,
}) => {
  const [fetchedEvent, setFetchedEvent] = useState<SecurityEvent | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(eventId && !initialEvent));
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<EventViewMode>(initialViewMode);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const event = useMemo(() => {
    if (!eventId) return null;
    if (fetchedEvent && fetchedEvent.id === eventId) return fetchedEvent;
    if (initialEvent && initialEvent.id === eventId) return initialEvent;
    return null;
  }, [eventId, fetchedEvent, initialEvent]);

  // Fetch authoritative event payload (supports browser refresh & direct navigation)
  useEffect(() => {
    let isMounted = true;

    const loadEvent = async () => {
      if (!eventId || typeof window === 'undefined') {
        return;
      }

      if (!initialEvent || initialEvent.id !== eventId) {
        setLoading(true);
      }
      setError(null);

      try {
        const fetched = await apiClient.getEventById(eventId);
        if (isMounted) {
          setFetchedEvent(fetched);
        }
      } catch (err) {
        if (isMounted && (!initialEvent || initialEvent.id !== eventId)) {
          setError(
            err instanceof Error && err.message
              ? err.message
              : 'Failed to load security event details.'
          );
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    void loadEvent();

    return () => {
      isMounted = false;
    };
  }, [eventId, initialEvent, reloadNonce]);

  // Escape closes the investigation workspace and returns cleanly to Security Events
  useEffect(() => {
    if (!eventId || typeof window === 'undefined') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [eventId, onClose]);

  const explanation = useMemo(() => {
    if (!event) return null;
    return buildSecurityEventExplanation(event);
  }, [event]);

  if (!eventId) return null;

  const handleCopy = (text: string, key: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const extracted = explanation?.extractedEvidence;
  const displayType = extracted?.eventType || event?.event_type || 'unknown';
  const displayOutcome = extracted?.outcome || event?.outcome || 'unknown';
  const displayTimeIst = extracted?.timestampIst || '—';
  const displayTimeUtc = extracted?.timestampUtc || '—';

  return (
    <div
      className="fixed inset-y-0 right-0 left-0 lg:left-64 z-40 flex flex-col bg-[#FAFAF8] text-[#18181B] overflow-x-hidden"
      role="region"
      aria-label={`Security Event Investigation Workspace ${eventId}`}
    >
      {/* Top Investigation Header */}
      <header className="sticky top-0 z-30 border-b border-[#E4E4E7] bg-white">
        <div className="mx-auto max-w-[1440px] px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            {/* Left: Back Navigation + Event Identity */}
            <div className="flex min-w-0 flex-1 flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-4">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:border-[#FACC15] hover:bg-[#FEF3C7] transition"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-[#A16207]" />
                <span>Back to Security Events</span>
              </button>

              <div className="hidden h-7 w-px bg-[#E4E4E7] sm:block" aria-hidden="true" />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] bg-zinc-50 px-2 py-0.5 font-mono text-xs font-bold text-[#18181B]">
                    <Terminal className="h-3 w-3 text-[#A16207]" />
                    <span>{displayType}</span>
                  </span>

                  <OutcomeBadge outcome={displayOutcome} />

                  <span
                    className="inline-flex items-center gap-1 text-xs text-[#71717A]"
                    title={displayTimeUtc !== '—' ? `UTC: ${displayTimeUtc}` : undefined}
                  >
                    <Clock className="h-3.5 w-3.5 text-[#A16207]" />
                    <span className="font-mono font-medium text-[#18181B]">{displayTimeIst}</span>
                  </span>

                  <span className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] bg-zinc-50 px-2 py-0.5 font-mono text-[11px] text-[#52525B] max-w-full truncate">
                    <span className="truncate">{eventId}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(eventId, 'header-event-id')}
                      className="ml-0.5 text-[#71717A] hover:text-[#18181B]"
                      aria-label="Copy Event ID"
                      title="Copy Event ID"
                    >
                      {copiedKey === 'header-event-id' ? (
                        <Check className="h-3 w-3 text-[#15803D]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </span>
                </div>

                <h1 className="mt-1.5 text-base font-bold tracking-tight text-[#18181B] sm:text-lg">
                  Security Event Investigation
                </h1>
              </div>
            </div>

            {/* Right: Simple Explanation / Technical Details Segmented Toggle */}
            <div
              role="tablist"
              aria-label="Security event inspection view mode"
              className="inline-flex w-full shrink-0 rounded-lg border border-[#E4E4E7] bg-zinc-100 p-1 sm:w-auto"
            >
              <button
                type="button"
                role="tab"
                id="event-tab-simple"
                aria-selected={viewMode === 'simple'}
                aria-controls="event-panel-simple"
                onClick={() => setViewMode('simple')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition sm:flex-initial ${
                  viewMode === 'simple'
                    ? 'border border-[#FDE68A] bg-[#FEF3C7] text-[#18181B]'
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
                id="event-tab-technical"
                aria-selected={viewMode === 'technical'}
                aria-controls="event-panel-technical"
                onClick={() => setViewMode('technical')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition sm:flex-initial ${
                  viewMode === 'technical'
                    ? 'border border-[#FDE68A] bg-[#FEF3C7] text-[#18181B]'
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
        </div>
      </header>

      {/* Main Scrollable Investigation Workspace */}
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
          {loading && !event && (
            <div className="space-y-4 py-4">
              <div className="h-24 animate-pulse rounded-xl border border-[#E4E4E7] bg-white" />
              <div className="h-64 animate-pulse rounded-xl border border-[#E4E4E7] bg-white" />
            </div>
          )}

          {error && !event && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-900 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                <div>
                  <h2 className="font-semibold">Unable to Load Security Event</h2>
                  <p className="mt-0.5 text-xs text-red-800">{error}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-zinc-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to Security Events</span>
                </button>
              </div>
            </div>
          )}

          {event && explanation && extracted && (
            <>
              {/* Overview Strip (single structured surface, no card grid clutter) */}
              <section
                aria-label="Event Overview"
                className="rounded-xl border border-[#E4E4E7] bg-white px-5 py-4"
              >
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A] mb-3">
                  Overview
                </h2>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-[#E4E4E7] pt-3 text-xs sm:grid-cols-3 lg:grid-cols-7">
                  <div>
                    <dt className="text-[#71717A]">Event Type</dt>
                    <dd className="mt-1 font-mono font-semibold text-[#18181B] break-all">
                      {extracted.eventType}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#71717A]">Outcome</dt>
                    <dd className="mt-1">
                      <OutcomeBadge outcome={extracted.outcome} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#71717A]">Username</dt>
                    <dd className="mt-1 font-mono font-medium text-[#18181B] break-all">
                      {extracted.username || <span className="text-[#71717A] italic">Not recorded</span>}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#71717A]">Source IP</dt>
                    <dd className="mt-1 font-mono font-medium text-[#18181B] break-all">
                      {extracted.sourceIp || <span className="text-[#71717A] italic">Not recorded</span>}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#71717A]">Asset ID</dt>
                    <dd className="mt-1 font-mono font-medium text-[#18181B] break-all">
                      {extracted.assetId || <span className="text-[#71717A] italic">Not recorded</span>}
                    </dd>
                  </div>
                  <div title={`UTC: ${extracted.timestampUtc}`}>
                    <dt className="text-[#71717A]">Event Time (IST)</dt>
                    <dd className="mt-1 font-mono font-medium text-[#18181B]">
                      {extracted.timestampIst}
                    </dd>
                  </div>
                  <div title={`UTC: ${extracted.createdAtUtc}`}>
                    <dt className="text-[#71717A]">Ingested Time (IST)</dt>
                    <dd className="mt-1 font-mono font-medium text-[#18181B]">
                      {extracted.createdAtIst}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* SIMPLE EXPLANATION PANEL (Default View) */}
              {viewMode === 'simple' && (
                <section
                  id="event-panel-simple"
                  role="tabpanel"
                  aria-labelledby="event-tab-simple"
                  className="space-y-5"
                >
                  <div className="rounded-xl border border-[#E4E4E7] bg-white divide-y divide-[#E4E4E7]">
                    {/* Guide Banner */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-xl bg-[#FEF3C7]/35 px-6 py-4">
                      <div className="space-y-0.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A16207]">
                          {explanation.isFallback ? 'Safe Evidence Summary' : 'Simple Explanation'}
                        </span>
                        <h2 className="text-base font-bold text-[#18181B] sm:text-lg">
                          {explanation.plainTitle}
                        </h2>
                      </div>
                      <span className="rounded-md border border-[#FDE68A] bg-white px-2.5 py-1 font-mono text-xs font-semibold text-[#A16207]">
                        {explanation.templateLabel}
                      </span>
                    </div>

                    {/* 1. What happened? */}
                    <div className="p-6 sm:px-7 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <HelpCircle className="h-4 w-4 shrink-0 text-[#A16207]" />
                        <h3 className="text-base font-semibold text-[#18181B]">What happened?</h3>
                      </div>
                      <div className="max-w-4xl space-y-2 text-sm text-[#18181B] leading-relaxed">
                        {explanation.whatHappened.map((paragraph, idx) => (
                          <p key={idx}>{paragraph}</p>
                        ))}
                      </div>
                    </div>

                    {/* 2. Why does it matter? */}
                    <div className="p-6 sm:px-7 space-y-3">
                      <div className="flex items-center gap-2">
                        <Info className="h-4 w-4 shrink-0 text-[#A16207]" />
                        <h3 className="text-base font-semibold text-[#18181B]">
                          Why does it matter?
                        </h3>
                      </div>
                      <p className="max-w-4xl text-sm text-[#18181B] leading-relaxed">
                        {explanation.whyItMatters.summary}
                      </p>
                      {explanation.whyItMatters.distinctionNote && (
                        <div className="max-w-4xl rounded-r-lg border-l-4 border-amber-400 bg-amber-50/60 px-4 py-3 text-sm text-[#18181B] leading-relaxed">
                          {explanation.whyItMatters.distinctionNote}
                        </div>
                      )}
                    </div>

                    {/* 3. Recommended action (single native numbered list) */}
                    <div className="p-6 sm:px-7 space-y-3.5">
                      <div className="flex items-center gap-2">
                        <CheckSquare className="h-4 w-4 shrink-0 text-[#A16207]" />
                        <h3 className="text-base font-semibold text-[#18181B]">
                          Recommended action
                        </h3>
                      </div>
                      <p className="max-w-4xl rounded-lg border border-[#E4E4E7] bg-[#FAFAF8] px-3.5 py-2 text-xs text-[#52525B]">
                        {explanation.recommendedAction.disclaimer}
                      </p>
                      <ol className="max-w-4xl list-decimal space-y-2.5 pl-5 text-sm text-[#18181B] marker:font-semibold marker:text-[#A16207]">
                        {explanation.recommendedAction.steps.map((step) => (
                          <li key={step.step} className="pl-1.5 leading-relaxed">
                            <div className="font-semibold text-[#18181B]">{step.title}</div>
                            <p className="mt-0.5 text-xs sm:text-sm text-[#52525B] leading-relaxed">
                              {step.detail}
                            </p>
                          </li>
                        ))}
                      </ol>
                    </div>

                    {/* 4. Prevention */}
                    <div className="p-6 sm:px-7 space-y-3.5">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 shrink-0 text-[#15803D]" />
                        <h3 className="text-base font-semibold text-[#18181B]">Prevention</h3>
                      </div>
                      <ul className="max-w-4xl list-disc space-y-2.5 pl-5 text-sm text-[#18181B] marker:text-[#15803D]">
                        {explanation.prevention.map((tip) => (
                          <li key={tip.title} className="pl-1.5 leading-relaxed">
                            <span className="font-semibold text-[#18181B]">{tip.title}</span>
                            <span className="block text-xs sm:text-sm text-[#52525B] mt-0.5">
                              {tip.detail}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* 5. Evidence note (rendered only when missing/clarifying telemetry exists) */}
                    {explanation.evidenceNotes.length > 0 && (
                      <div className="p-6 sm:px-7 space-y-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">
                          Evidence note
                        </h3>
                        <div className="max-w-4xl space-y-1 text-xs sm:text-sm text-[#52525B] leading-relaxed">
                          {explanation.evidenceNotes.map((note) => (
                            <p key={note}>{note}</p>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Original raw log (preserved separately) + Technical Details pivot */}
                    <div className="flex flex-col gap-3 rounded-b-xl bg-zinc-50/70 px-6 py-3.5 text-xs sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 flex-1 text-[#52525B]">
                        {extracted.rawMessage ? (
                          <div className="space-y-1">
                            <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                              Original raw log
                            </span>
                            <code className="block overflow-x-auto whitespace-pre-wrap break-words rounded border border-[#E4E4E7] bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#18181B]">
                              {extracted.rawMessage}
                            </code>
                          </div>
                        ) : (
                          <span>
                            Complete original fields and raw JSON metadata are available in Technical
                            Details.
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setViewMode('technical')}
                        className="shrink-0 font-semibold text-[#A16207] hover:underline text-left sm:self-end"
                      >
                        Switch to Technical Details
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {/* TECHNICAL DETAILS PANEL (Complete Preserved Evidence) */}
              {viewMode === 'technical' && (
                <section
                  id="event-panel-technical"
                  role="tabpanel"
                  aria-labelledby="event-tab-technical"
                  className="rounded-xl border border-[#E4E4E7] bg-white divide-y divide-[#E4E4E7]"
                >
                  {/* Technical Header */}
                  <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                    <div>
                      <h2 className="text-sm font-semibold text-[#18181B]">
                        Technical Details &amp; Preserved Evidence
                      </h2>
                      <p className="mt-0.5 text-xs text-[#71717A]">
                        Complete recorded event attributes, collector fields, and raw JSON metadata
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(JSON.stringify(event, null, 2), 'full-event-json')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] hover:border-[#FACC15] hover:bg-[#FEF3C7] transition"
                    >
                      {copiedKey === 'full-event-json' ? (
                        <Check className="h-3.5 w-3.5 text-[#15803D]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[#71717A]" />
                      )}
                      <span>
                        {copiedKey === 'full-event-json' ? 'Copied Event JSON' : 'Copy Event JSON'}
                      </span>
                    </button>
                  </div>

                  {/* Structured Telemetry & Collector Fields */}
                  <div className="p-6 space-y-4">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                      Event &amp; Collector Fields
                    </h3>
                    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
                      <div>
                        <dt className="text-[#71717A]">Event ID</dt>
                        <dd className="mt-1 flex items-center gap-1.5 font-mono text-[#18181B] break-all">
                          <span>{extracted.id}</span>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">Event Type</dt>
                        <dd className="mt-1 font-mono text-[#18181B]">{extracted.eventType}</dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">Outcome</dt>
                        <dd className="mt-1">
                          <OutcomeBadge outcome={extracted.outcome} />
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">Username</dt>
                        <dd className="mt-1 font-mono text-[#18181B] break-all">
                          {extracted.username || 'Not recorded'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">Source IP</dt>
                        <dd className="mt-1 font-mono text-[#18181B] break-all">
                          {extracted.sourceIp || 'Not recorded'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">Asset ID</dt>
                        <dd className="mt-1 font-mono text-[#18181B] break-all">
                          {extracted.assetId || 'Not recorded'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">Event Timestamp</dt>
                        <dd className="mt-1 font-mono text-[#18181B]">
                          <div>{extracted.timestampIst} (IST)</div>
                          <div className="text-[11px] text-[#71717A]">
                            {extracted.timestampUtc}
                            {extracted.timestamp ? ` (${extracted.timestamp})` : ''}
                          </div>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">Ingestion Timestamp</dt>
                        <dd className="mt-1 font-mono text-[#18181B]">
                          <div>{extracted.createdAtIst} (IST)</div>
                          <div className="text-[11px] text-[#71717A]">
                            {extracted.createdAtUtc}
                            {extracted.createdAt ? ` (${extracted.createdAt})` : ''}
                          </div>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">Action</dt>
                        <dd className="mt-1 font-mono text-[#18181B]">
                          {extracted.action || 'Not present'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">Syslog Identifier</dt>
                        <dd className="mt-1 font-mono text-[#18181B]">
                          {extracted.syslogIdentifier || 'Not present'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">PID</dt>
                        <dd className="mt-1 font-mono text-[#18181B]">
                          {extracted.pid || 'Not present'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">Source</dt>
                        <dd className="mt-1 font-mono text-[#18181B]">
                          {extracted.source || 'Not present'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#71717A]">Collector</dt>
                        <dd className="mt-1 font-mono text-[#18181B]">
                          {extracted.collector || 'Not present'}
                        </dd>
                      </div>
                      {extracted.runas && (
                        <div>
                          <dt className="text-[#71717A]">Run As User</dt>
                          <dd className="mt-1 font-mono text-[#18181B]">{extracted.runas}</dd>
                        </div>
                      )}
                      {extracted.targetUser && (
                        <div>
                          <dt className="text-[#71717A]">Target User</dt>
                          <dd className="mt-1 font-mono text-[#18181B]">{extracted.targetUser}</dd>
                        </div>
                      )}
                      {extracted.commandSnippet && (
                        <div className="sm:col-span-2 lg:col-span-3">
                          <dt className="text-[#71717A]">Command Excerpt</dt>
                          <dd className="mt-1 rounded border border-[#E4E4E7] bg-[#FAFAF8] px-3 py-1.5 font-mono text-[11px] text-[#18181B] break-all">
                            {extracted.commandSnippet}
                          </dd>
                        </div>
                      )}
                      <div className="sm:col-span-2 lg:col-span-3">
                        <dt className="text-[#71717A]">Journal Cursor</dt>
                        <dd className="mt-1 flex items-center justify-between gap-2 rounded border border-[#E4E4E7] bg-[#FAFAF8] px-3 py-1.5 font-mono text-[11px] text-[#18181B]">
                          <span className="break-all">
                            {extracted.cursor || 'Not present in metadata'}
                          </span>
                          {extracted.cursor && (
                            <button
                              type="button"
                              onClick={() => handleCopy(extracted.cursor!, 'cursor')}
                              className="shrink-0 rounded border border-[#E4E4E7] bg-white px-2 py-0.5 text-[11px] font-sans font-medium text-[#18181B] hover:border-[#FACC15] hover:bg-[#FEF3C7]"
                            >
                              {copiedKey === 'cursor' ? 'Copied' : 'Copy'}
                            </button>
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Raw Event Message */}
                  <div className="p-6 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                        Raw Event Message
                      </h3>
                      {extracted.rawMessage && (
                        <button
                          type="button"
                          onClick={() => handleCopy(extracted.rawMessage!, 'raw-msg')}
                          className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] bg-white px-2 py-0.5 text-[11px] font-medium text-[#18181B] hover:border-[#FACC15] hover:bg-[#FEF3C7]"
                        >
                          {copiedKey === 'raw-msg' ? (
                            <Check className="h-3 w-3 text-[#15803D]" />
                          ) : (
                            <Copy className="h-3 w-3 text-[#71717A]" />
                          )}
                          <span>{copiedKey === 'raw-msg' ? 'Copied' : 'Copy'}</span>
                        </button>
                      )}
                    </div>
                    {extracted.rawMessage ? (
                      <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-[#E4E4E7] bg-[#FAFAF8] p-3.5 font-mono text-xs text-[#18181B] leading-relaxed">
                        {extracted.rawMessage}
                      </pre>
                    ) : (
                      <div className="flex items-center gap-2 rounded-lg border border-dashed border-[#E4E4E7] bg-zinc-50 px-4 py-3 text-xs text-[#71717A]">
                        <ShieldAlert className="h-4 w-4 shrink-0 text-[#A16207]" />
                        <span>No raw message excerpt recorded in metadata.</span>
                      </div>
                    )}
                  </div>

                  {/* Raw Metadata JSON (Copyable) */}
                  <div className="p-6 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                        Raw Metadata JSON
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(JSON.stringify(extracted.metadata, null, 2), 'metadata-json')
                        }
                        className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#18181B] hover:border-[#FACC15] hover:bg-[#FEF3C7]"
                      >
                        {copiedKey === 'metadata-json' ? (
                          <Check className="h-3 w-3 text-[#15803D]" />
                        ) : (
                          <Copy className="h-3 w-3 text-[#71717A]" />
                        )}
                        <span>{copiedKey === 'metadata-json' ? 'Copied' : 'Copy Metadata JSON'}</span>
                      </button>
                    </div>
                    <pre className="max-h-96 overflow-auto rounded-lg border border-zinc-800 bg-zinc-900 p-4 font-mono text-xs text-zinc-100 leading-relaxed">
                      {JSON.stringify(extracted.metadata, null, 2)}
                    </pre>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
};
