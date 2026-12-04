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
import { InvestigationWorkspaceShell } from '../common/InvestigationWorkspaceShell';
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
  const [event, setEvent] = useState<SecurityEvent | null>(initialEvent);
  const [loading, setLoading] = useState<boolean>(!initialEvent);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<EventViewMode>(initialViewMode);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    setViewMode(initialViewMode);
  }, [eventId, initialViewMode]);

  useEffect(() => {
    if (!eventId) {
      setEvent(null);
      setError(null);
      setLoading(false);
      return;
    }

    let isMounted = true;
    setError(null);
    if (initialEvent && initialEvent.id === eventId) {
      setEvent(initialEvent);
      setLoading(false);
    } else {
      setEvent(null);
      setLoading(true);
    }

    const loadEvent = async () => {
      try {
        const fetched = await apiClient.getEventById(eventId);
        if (isMounted) {
          setEvent(fetched);
          setError(null);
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

  const headerMeta = (
    <>
      <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2 py-0.5 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
        <Terminal className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
        <span>{displayType}</span>
      </span>

      <OutcomeBadge outcome={displayOutcome} />

      <span
        className="inline-flex items-center gap-1 text-[13px] text-[var(--edusec-text-secondary)]"
        title={displayTimeUtc !== '—' ? `UTC: ${displayTimeUtc}` : undefined}
      >
        <Clock className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
        <span className="font-mono font-medium text-[var(--edusec-text-primary)]">
          {displayTimeIst}
        </span>
      </span>

      <span className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2 py-0.5 font-mono text-[13px] text-[var(--edusec-text-secondary)] max-w-full truncate">
        <span className="truncate">{eventId}</span>
        <button
          type="button"
          onClick={() => handleCopy(eventId, 'header-event-id')}
          className="ml-0.5 text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)] cursor-pointer"
          aria-label="Copy Event ID"
          title="Copy Event ID"
        >
          {copiedKey === 'header-event-id' ? (
            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </button>
      </span>
    </>
  );

  const headerActions = (
    <div
      role="tablist"
      aria-label="Security event inspection view mode"
      className="inline-flex w-full shrink-0 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-0.5 sm:w-auto"
    >
      <button
        type="button"
        role="tab"
        id="event-tab-simple"
        aria-selected={viewMode === 'simple'}
        aria-controls="event-panel-simple"
        onClick={() => setViewMode('simple')}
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
        id="event-tab-technical"
        aria-selected={viewMode === 'technical'}
        aria-controls="event-panel-technical"
        onClick={() => setViewMode('technical')}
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
  );

  return (
    <InvestigationWorkspaceShell
      ariaLabel={`Security Event Investigation Workspace ${eventId}`}
      backLabel="Back to Security Events"
      title="Security Event Investigation"
      headerMeta={headerMeta}
      headerActions={headerActions}
      onClose={onClose}
    >
      <div className="mx-auto max-w-[1200px] space-y-6 px-4 py-6 sm:px-8">
        {loading && !event && (
          <div className="space-y-4 py-4">
            <div className="h-24 animate-pulse rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)]" />
            <div className="h-64 animate-pulse rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)]" />
          </div>
        )}

        {error && !event && (
          <div className="rounded-[6px] border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-5 text-[15px] text-red-900 dark:text-red-200 space-y-3">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
              <div>
                <h2 className="text-[18px] font-medium">Unable to Load Security Event</h2>
                <p className="mt-0.5 text-[14px]">{error}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-red-300 dark:border-red-800 bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950/50 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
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
              className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-5 py-4"
            >
              <h2 className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)] mb-3">
                Overview
              </h2>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-[var(--edusec-border)] pt-3 text-[13px] sm:grid-cols-3 lg:grid-cols-7">
                <div>
                  <dt className="text-[var(--edusec-text-secondary)]">Event Type</dt>
                  <dd className="mt-1 font-mono font-medium text-[var(--edusec-text-primary)] break-all">
                    {extracted.eventType}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--edusec-text-secondary)]">Outcome</dt>
                  <dd className="mt-1">
                    <OutcomeBadge outcome={extracted.outcome} />
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--edusec-text-secondary)]">Username</dt>
                  <dd className="mt-1 text-[14px] font-medium text-[var(--edusec-text-primary)] break-all">
                    {extracted.username || (
                      <span className="text-[var(--edusec-text-secondary)] italic">Not recorded</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--edusec-text-secondary)]">Source IP</dt>
                  <dd className="mt-1 font-mono font-medium text-[var(--edusec-text-primary)] break-all">
                    {extracted.sourceIp || (
                      <span className="font-sans text-[var(--edusec-text-secondary)] italic">
                        Not recorded
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--edusec-text-secondary)]">Asset ID</dt>
                  <dd className="mt-1 text-[14px] font-medium text-[var(--edusec-text-primary)] break-all">
                    {extracted.assetId || (
                      <span className="text-[var(--edusec-text-secondary)] italic">Not recorded</span>
                    )}
                  </dd>
                </div>
                <div title={`UTC: ${extracted.timestampUtc}`}>
                  <dt className="text-[var(--edusec-text-secondary)]">Event Time (IST)</dt>
                  <dd className="mt-1 font-mono font-medium text-[var(--edusec-text-primary)]">
                    {extracted.timestampIst}
                  </dd>
                </div>
                <div title={`UTC: ${extracted.createdAtUtc}`}>
                  <dt className="text-[var(--edusec-text-secondary)]">Ingested Time (IST)</dt>
                  <dd className="mt-1 font-mono font-medium text-[var(--edusec-text-primary)]">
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
                <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] divide-y divide-[var(--edusec-border)]">
                  {/* Guide Banner */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-[6px] bg-[var(--edusec-bg-secondary)] px-6 py-4">
                    <div className="space-y-0.5">
                      <span className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                        {explanation.isFallback ? 'Safe Evidence Summary' : 'Simple Explanation'}
                      </span>
                      <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                        {explanation.plainTitle}
                      </h2>
                    </div>
                    <span className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2.5 py-1 text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                      {explanation.templateLabel}
                    </span>
                  </div>

                  {/* 1. What happened? */}
                  <div className="p-6 sm:px-7 space-y-2.5">
                    <div className="flex items-center gap-2">
                      <HelpCircle className="h-5 w-5 shrink-0 text-[var(--edusec-text-secondary)]" />
                      <h3 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                        What happened?
                      </h3>
                    </div>
                    <div className="max-w-4xl space-y-2 text-[15px] text-[var(--edusec-text-primary)] leading-relaxed">
                      {explanation.whatHappened.map((paragraph, idx) => (
                        <p key={idx}>{paragraph}</p>
                      ))}
                    </div>
                  </div>

                  {/* 2. Why does it matter? */}
                  <div className="p-6 sm:px-7 space-y-3">
                    <div className="flex items-center gap-2">
                      <Info className="h-5 w-5 shrink-0 text-[var(--edusec-text-secondary)]" />
                      <h3 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                        Why does it matter?
                      </h3>
                    </div>
                    <p className="max-w-4xl text-[15px] text-[var(--edusec-text-primary)] leading-relaxed">
                      {explanation.whyItMatters.summary}
                    </p>
                    {explanation.whyItMatters.distinctionNote && (
                      <div className="max-w-4xl rounded-r-[4px] border-l-2 border-[var(--edusec-text-primary)] bg-[var(--edusec-bg-secondary)] px-4 py-3 text-[14px] text-[var(--edusec-text-primary)] leading-relaxed">
                        {explanation.whyItMatters.distinctionNote}
                      </div>
                    )}
                  </div>

                  {/* 3. Recommended action (single native numbered list) */}
                  <div className="p-6 sm:px-7 space-y-3.5">
                    <div className="flex items-center gap-2">
                      <CheckSquare className="h-5 w-5 shrink-0 text-[var(--edusec-text-secondary)]" />
                      <h3 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                        Recommended action
                      </h3>
                    </div>
                    <p className="max-w-4xl rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-3.5 py-2 text-[14px] text-[var(--edusec-text-secondary)]">
                      {explanation.recommendedAction.disclaimer}
                    </p>
                    <ol className="max-w-4xl list-decimal space-y-3 pl-5 text-[15px] text-[var(--edusec-text-primary)] marker:font-medium marker:text-[var(--edusec-text-secondary)]">
                      {explanation.recommendedAction.steps.map((step) => (
                        <li key={step.step} className="pl-1.5 leading-relaxed">
                          <div className="font-medium text-[var(--edusec-text-primary)]">
                            {step.title}
                          </div>
                          <p className="mt-0.5 text-[14px] text-[var(--edusec-text-secondary)] leading-relaxed">
                            {step.detail}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </div>

                  {/* 4. Prevention */}
                  <div className="p-6 sm:px-7 space-y-3.5">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <h3 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                        Prevention
                      </h3>
                    </div>
                    <ul className="max-w-4xl list-disc space-y-3 pl-5 text-[15px] text-[var(--edusec-text-primary)] marker:text-emerald-600 dark:marker:text-emerald-400">
                      {explanation.prevention.map((tip) => (
                        <li key={tip.title} className="pl-1.5 leading-relaxed">
                          <span className="font-medium text-[var(--edusec-text-primary)]">
                            {tip.title}
                          </span>
                          <span className="block text-[14px] text-[var(--edusec-text-secondary)] mt-0.5">
                            {tip.detail}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* 5. Evidence note (rendered only when missing/clarifying telemetry exists) */}
                  {explanation.evidenceNotes.length > 0 && (
                    <div className="p-6 sm:px-7 space-y-2">
                      <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                        Evidence note
                      </h3>
                      <div className="max-w-4xl space-y-1 text-[14px] text-[var(--edusec-text-secondary)] leading-relaxed">
                        {explanation.evidenceNotes.map((note) => (
                          <p key={note}>{note}</p>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Original raw log (preserved separately) + Technical Details pivot */}
                  <div className="flex flex-col gap-3 rounded-b-[6px] bg-[var(--edusec-bg-secondary)] px-6 py-4 text-[14px] sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1 text-[var(--edusec-text-secondary)]">
                      {extracted.rawMessage ? (
                        <div className="space-y-1.5">
                          <span className="block text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                            Original raw log
                          </span>
                          <code className="block overflow-x-auto whitespace-pre-wrap break-words rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 py-2 font-mono text-[13px] text-[var(--edusec-text-primary)]">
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
                      className="shrink-0 text-[14px] font-medium text-[var(--edusec-text-primary)] underline-offset-4 hover:underline text-left sm:self-end cursor-pointer"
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
                className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] divide-y divide-[var(--edusec-border)]"
              >
                {/* Technical Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                  <div>
                    <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                      Technical Details &amp; Preserved Evidence
                    </h2>
                    <p className="mt-0.5 text-[14px] text-[var(--edusec-text-secondary)]">
                      Complete recorded event attributes, collector fields, and raw JSON metadata
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(JSON.stringify(event, null, 2), 'full-event-json')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors cursor-pointer"
                  >
                    {copiedKey === 'full-event-json' ? (
                      <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
                    )}
                    <span>
                      {copiedKey === 'full-event-json' ? 'Copied Event JSON' : 'Copy Event JSON'}
                    </span>
                  </button>
                </div>

                {/* Structured Telemetry & Collector Fields */}
                <div className="p-6 space-y-4">
                  <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                    Event &amp; Collector Fields
                  </h3>
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-4 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Event ID</dt>
                      <dd className="mt-1 flex items-center gap-1.5 font-mono text-[var(--edusec-text-primary)] break-all">
                        <span>{extracted.id}</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Event Type</dt>
                      <dd className="mt-1 font-mono text-[var(--edusec-text-primary)]">
                        {extracted.eventType}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Outcome</dt>
                      <dd className="mt-1">
                        <OutcomeBadge outcome={extracted.outcome} />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Username</dt>
                      <dd className="mt-1 text-[14px] text-[var(--edusec-text-primary)] break-all">
                        {extracted.username || 'Not recorded'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Source IP</dt>
                      <dd className="mt-1 font-mono text-[var(--edusec-text-primary)] break-all">
                        {extracted.sourceIp || 'Not recorded'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Asset ID</dt>
                      <dd className="mt-1 text-[14px] text-[var(--edusec-text-primary)] break-all">
                        {extracted.assetId || 'Not recorded'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Event Timestamp</dt>
                      <dd className="mt-1 font-mono text-[var(--edusec-text-primary)]">
                        <div>{extracted.timestampIst} (IST)</div>
                        <div className="text-[13px] text-[var(--edusec-text-secondary)]">
                          {extracted.timestampUtc}
                          {extracted.timestamp ? ` (${extracted.timestamp})` : ''}
                        </div>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Ingestion Timestamp</dt>
                      <dd className="mt-1 font-mono text-[var(--edusec-text-primary)]">
                        <div>{extracted.createdAtIst} (IST)</div>
                        <div className="text-[13px] text-[var(--edusec-text-secondary)]">
                          {extracted.createdAtUtc}
                          {extracted.createdAt ? ` (${extracted.createdAt})` : ''}
                        </div>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Action</dt>
                      <dd className="mt-1 text-[14px] text-[var(--edusec-text-primary)]">
                        {extracted.action || 'Not present'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Syslog Identifier</dt>
                      <dd className="mt-1 font-mono text-[var(--edusec-text-primary)]">
                        {extracted.syslogIdentifier || 'Not present'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">PID</dt>
                      <dd className="mt-1 font-mono text-[var(--edusec-text-primary)]">
                        {extracted.pid || 'Not present'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Source</dt>
                      <dd className="mt-1 text-[14px] text-[var(--edusec-text-primary)]">
                        {extracted.source || 'Not present'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--edusec-text-secondary)]">Collector</dt>
                      <dd className="mt-1 text-[14px] text-[var(--edusec-text-primary)]">
                        {extracted.collector || 'Not present'}
                      </dd>
                    </div>
                    {extracted.runas && (
                      <div>
                        <dt className="text-[var(--edusec-text-secondary)]">Run As User</dt>
                        <dd className="mt-1 text-[14px] text-[var(--edusec-text-primary)]">
                          {extracted.runas}
                        </dd>
                      </div>
                    )}
                    {extracted.targetUser && (
                      <div>
                        <dt className="text-[var(--edusec-text-secondary)]">Target User</dt>
                        <dd className="mt-1 text-[14px] text-[var(--edusec-text-primary)]">
                          {extracted.targetUser}
                        </dd>
                      </div>
                    )}
                    {extracted.commandSnippet && (
                      <div className="sm:col-span-2 lg:col-span-3">
                        <dt className="text-[var(--edusec-text-secondary)]">Command Excerpt</dt>
                        <dd className="mt-1 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-3 py-2 font-mono text-[13px] text-[var(--edusec-text-primary)] break-all">
                          {extracted.commandSnippet}
                        </dd>
                      </div>
                    )}
                    <div className="sm:col-span-2 lg:col-span-3">
                      <dt className="text-[var(--edusec-text-secondary)]">Journal Cursor</dt>
                      <dd className="mt-1 flex items-center justify-between gap-2 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-3 py-2 font-mono text-[13px] text-[var(--edusec-text-primary)]">
                        <span className="break-all">
                          {extracted.cursor || 'Not present in metadata'}
                        </span>
                        {extracted.cursor && (
                          <button
                            type="button"
                            onClick={() => handleCopy(extracted.cursor!, 'cursor')}
                            className="shrink-0 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2.5 py-1 font-sans text-[13px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] cursor-pointer"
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
                    <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                      Raw Event Message
                    </h3>
                    {extracted.rawMessage && (
                      <button
                        type="button"
                        onClick={() => handleCopy(extracted.rawMessage!, 'raw-msg')}
                        className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2.5 text-[13px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] cursor-pointer"
                      >
                        {copiedKey === 'raw-msg' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                        )}
                        <span>{copiedKey === 'raw-msg' ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}
                  </div>
                  {extracted.rawMessage ? (
                    <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-3.5 font-mono text-[13px] text-[var(--edusec-text-primary)] leading-relaxed">
                      {extracted.rawMessage}
                    </pre>
                  ) : (
                    <div className="flex items-center gap-2 rounded-[4px] border border-dashed border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-4 py-3 text-[14px] text-[var(--edusec-text-secondary)]">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--edusec-text-secondary)]" />
                      <span>No raw message excerpt recorded in metadata.</span>
                    </div>
                  )}
                </div>

                {/* Raw Metadata JSON (Copyable) */}
                <div className="p-6 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-secondary)]">
                      Raw Metadata JSON
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(JSON.stringify(extracted.metadata, null, 2), 'metadata-json')
                      }
                      className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[13px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] cursor-pointer"
                    >
                      {copiedKey === 'metadata-json' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                      )}
                      <span>{copiedKey === 'metadata-json' ? 'Copied' : 'Copy Metadata JSON'}</span>
                    </button>
                  </div>
                  <pre className="max-h-96 overflow-auto rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-4 font-mono text-[13px] text-[var(--edusec-text-primary)] leading-relaxed">
                    {JSON.stringify(extracted.metadata, null, 2)}
                  </pre>
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </InvestigationWorkspaceShell>
  );
};
