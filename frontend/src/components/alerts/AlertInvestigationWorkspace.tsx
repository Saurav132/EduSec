import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  FileCode2,
  Fingerprint,
  FolderKanban,
  Info,
  ListChecks,
  Network,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';
import { apiClient, ApiError } from '../../api/client';
import type { Alert } from '../../types';
import { buildAlertExplanation } from '../../utils/alertExplanation';
import { InvestigationWorkspaceShell } from '../common/InvestigationWorkspaceShell';
import { SeverityBadge } from '../common/SeverityBadge';
import { StatusBadge } from '../common/StatusBadge';

export type AlertInvestigationTab = 'simple' | 'technical';

interface AlertInvestigationWorkspaceProps {
  alertId: string;
  initialAlert?: Alert | null;
  onClose: () => void;
  onEscalateToIncident?: (alertId: string) => void;
  initialTab?: AlertInvestigationTab;
  reloadNonce?: number;
}

export const AlertInvestigationWorkspace: React.FC<AlertInvestigationWorkspaceProps> = ({
  alertId,
  initialAlert = null,
  onClose,
  onEscalateToIncident,
  initialTab = 'simple',
  reloadNonce = 0,
}) => {
  const [alert, setAlert] = useState<Alert | null>(initialAlert);
  const [loading, setLoading] = useState<boolean>(!initialAlert);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<AlertInvestigationTab>(initialTab);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState<number>(0);

  useEffect(() => {
    setAlert(initialAlert);
    setNotFound(false);
    setError(null);
  }, [alertId, initialAlert]);

  useEffect(() => {
    let cancelled = false;

    const loadAlert = async () => {
      if (!initialAlert) {
        setLoading(true);
      }
      setError(null);
      setNotFound(false);

      try {
        const fetched = await apiClient.getAlertById(alertId);
        if (!cancelled) {
          setAlert(fetched);
          setLoading(false);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) {
          setAlert(null);
          setNotFound(true);
          setError(`Security alert "${alertId}" was not found.`);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load alert evidence from backend.'
          );
        }
        setLoading(false);
      }
    };

    loadAlert();
    return () => {
      cancelled = true;
    };
  }, [alertId, initialAlert, reloadNonce, retryTick]);

  const handleCopy = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, 1800);
  };

  const activeAlert = alert;
  const explanation = activeAlert ? buildAlertExplanation(activeAlert) : null;
  const ev = explanation ? explanation.extractedEvidence : null;

  const headerMeta =
    activeAlert && ev ? (
      <>
        <SeverityBadge severity={activeAlert.severity} size="sm" />
        <StatusBadge status={activeAlert.status} />
        <span className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2 py-0.5 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
          {ev.ruleId}
        </span>
        <span
          className="inline-flex items-center gap-1 font-mono text-[13px] text-[var(--edusec-text-secondary)] cursor-help"
          title={`UTC: ${ev.createdAtUtc}`}
        >
          <Clock className="h-3.5 w-3.5" />
          <span>{ev.createdAtIst} IST</span>
        </span>
        <button
          type="button"
          onClick={() => handleCopy('alert-id', activeAlert.id)}
          className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2 py-0.5 font-mono text-[13px] text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors cursor-pointer"
          title="Copy Alert ID"
        >
          <span>{activeAlert.id}</span>
          {copiedKey === 'alert-id' ? (
            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </button>
      </>
    ) : (
      <span className="font-mono text-[13px] text-[var(--edusec-text-secondary)]">
        Alert ID: {alertId}
      </span>
    );

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2.5">
      {activeAlert && (
        <div
          role="tablist"
          aria-label="Alert investigation view"
          className="inline-flex rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-0.5"
        >
          <button
            id="alert-tab-simple"
            type="button"
            role="tab"
            aria-selected={activeTab === 'simple'}
            aria-controls="alert-panel-simple"
            onClick={() => setActiveTab('simple')}
            className={`inline-flex h-8 items-center rounded-[3px] px-3 text-[14px] font-medium transition-colors cursor-pointer ${
              activeTab === 'simple'
                ? 'bg-[var(--edusec-accent)] text-[var(--edusec-accent-text)]'
                : 'text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)]'
            }`}
          >
            Simple Explanation
          </button>
          <button
            id="alert-tab-technical"
            type="button"
            role="tab"
            aria-selected={activeTab === 'technical'}
            aria-controls="alert-panel-technical"
            onClick={() => setActiveTab('technical')}
            className={`inline-flex h-8 items-center rounded-[3px] px-3 text-[14px] font-medium transition-colors cursor-pointer ${
              activeTab === 'technical'
                ? 'bg-[var(--edusec-accent)] text-[var(--edusec-accent-text)]'
                : 'text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)]'
            }`}
          >
            Technical Details
          </button>
        </div>
      )}

      {activeAlert && onEscalateToIncident && (
        <button
          type="button"
          onClick={() => onEscalateToIncident(activeAlert.id)}
          className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[var(--edusec-accent)] px-3.5 text-[14px] font-medium text-[var(--edusec-accent-text)] hover:bg-[var(--edusec-accent-hover)] transition-colors cursor-pointer"
        >
          <FolderKanban className="h-4 w-4" />
          <span>Escalate to Incident</span>
        </button>
      )}
    </div>
  );

  return (
    <InvestigationWorkspaceShell
      ariaLabel="Alert investigation workspace"
      backLabel="Back to Alerts"
      title={explanation ? explanation.plainTitle : 'Alert Investigation'}
      headerMeta={headerMeta}
      headerActions={headerActions}
      onClose={onClose}
    >
      <div className="mx-auto max-w-[1200px] space-y-6 px-4 py-6 sm:px-8">
        {loading && !activeAlert && (
          <div className="flex flex-col items-center justify-center rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] py-16 text-center">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--edusec-border)] border-t-[var(--edusec-text-primary)]" />
            <p className="mt-3 text-[15px] text-[var(--edusec-text-secondary)]">
              Loading alert evidence and correlated records...
            </p>
          </div>
        )}

        {error && !activeAlert && (
          <div className="rounded-[6px] border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-6 text-red-900 dark:text-red-200">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
              <div className="space-y-3">
                <div>
                  <h2 className="text-[18px] font-medium">
                    {notFound ? 'Alert Not Found' : 'Unable to Load Alert Details'}
                  </h2>
                  <p className="mt-1 text-[15px] leading-relaxed">{error}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!notFound && (
                    <button
                      type="button"
                      onClick={() => setRetryTick((t) => t + 1)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-red-300 dark:border-red-800 bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950/50 cursor-pointer"
                    >
                      <RefreshCw className="h-4 w-4" />
                      <span>Retry</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex h-9 items-center rounded-[4px] bg-[var(--edusec-accent)] px-3.5 text-[14px] font-medium text-[var(--edusec-accent-text)] hover:bg-[var(--edusec-accent-hover)] cursor-pointer"
                  >
                    Back to Alerts
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {error && activeAlert && (
          <div className="flex items-center justify-between gap-3 rounded-[6px] border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-[14px] text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Showing cached alert data because live refresh failed: {error}</span>
            </div>
            <button
              type="button"
              onClick={() => setRetryTick((t) => t + 1)}
              className="rounded-[4px] border border-amber-400 dark:border-amber-700 px-2.5 py-1 text-[14px] font-medium hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {activeAlert && explanation && ev && activeTab === 'simple' && (
          <div
            id="alert-panel-simple"
            role="tabpanel"
            aria-labelledby="alert-tab-simple"
            className="space-y-6"
          >
            {/* Compact Recorded Evidence Summary Strip */}
            <section className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-5 py-3">
                <span className="text-[14px] font-medium text-[var(--edusec-text-primary)]">
                  {explanation.templateLabel}
                </span>
                <span className="text-[13px] text-[var(--edusec-text-secondary)]">
                  Deterministic analysis from stored alert &amp; evidence fields
                </span>
              </div>

              <div className="grid grid-cols-2 divide-y sm:grid-cols-5 sm:divide-y-0 sm:divide-x divide-[var(--edusec-border)]">
                <div className="px-4 py-3">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    <Network className="h-3.5 w-3.5" />
                    <span>Source IP</span>
                  </div>
                  <div className="mt-1 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)] break-all">
                    {ev.sourceIp ?? 'Not recorded'}
                  </div>
                </div>

                <div className="px-4 py-3">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    <User className="h-3.5 w-3.5" />
                    <span>Affected Accounts</span>
                  </div>
                  <div className="mt-1 text-[14px] font-medium text-[var(--edusec-text-primary)] break-words">
                    {ev.affectedUsernames.length > 0
                      ? ev.affectedUsernames.join(', ')
                      : 'Not recorded'}
                  </div>
                </div>

                <div className="px-4 py-3">
                  <div className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    Failures / Threshold
                  </div>
                  <div className="mt-1 tabular-nums text-[15px] font-medium text-[var(--edusec-text-primary)]">
                    {ev.failedCount !== null ? ev.failedCount : '—'}
                    {ev.threshold !== null ? ` / ${ev.threshold}` : ''}
                  </div>
                </div>

                <div className="px-4 py-3">
                  <div className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    Detection Window
                  </div>
                  <div className="mt-1 text-[14px] font-medium text-[var(--edusec-text-primary)]">
                    {ev.windowDurationLabel ?? 'Not recorded'}
                  </div>
                </div>

                <div className="px-4 py-3">
                  <div className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    Correlated Events
                  </div>
                  <div className="mt-1 tabular-nums text-[15px] font-medium text-[var(--edusec-text-primary)]">
                    {ev.relatedEventIds.length}
                  </div>
                </div>
              </div>
            </section>

            {/* Primary Narrative: What happened + Why does it matter */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <section className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-6">
                <div className="flex items-center gap-2 border-b border-[var(--edusec-border)] pb-3">
                  <ShieldAlert className="h-5 w-5 text-[var(--edusec-text-secondary)]" />
                  <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    What happened?
                  </h2>
                </div>

                <ul className="mt-4 space-y-3 text-[15px] leading-relaxed text-[var(--edusec-text-primary)]">
                  {explanation.whatHappened.map((line, index) => (
                    <li key={index} className="flex items-start gap-2.5">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--edusec-text-secondary)]" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>

                {ev.description && (
                  <div className="mt-5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-4 py-3">
                    <div className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                      Recorded alert summary
                    </div>
                    <p className="mt-1 text-[14px] leading-relaxed text-[var(--edusec-text-primary)]">
                      {ev.description}
                    </p>
                  </div>
                )}
              </section>

              <section className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-6">
                <div className="flex items-center gap-2 border-b border-[var(--edusec-border)] pb-3">
                  <Info className="h-5 w-5 text-[var(--edusec-text-secondary)]" />
                  <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    Why does it matter?
                  </h2>
                </div>

                <p className="mt-4 text-[15px] leading-relaxed text-[var(--edusec-text-primary)]">
                  {explanation.whyItMatters.summary}
                </p>

                {explanation.whyItMatters.contextNote && (
                  <div className="mt-4 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-4 py-3 text-[14px] leading-relaxed text-[var(--edusec-text-secondary)]">
                    <strong className="font-medium text-[var(--edusec-text-primary)]">
                      Scope note:{' '}
                    </strong>
                    {explanation.whyItMatters.contextNote}
                  </div>
                )}

                {explanation.evidenceNotes.length > 0 && (
                  <div className="mt-4 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-4 py-3">
                    <div className="text-[13px] font-medium text-[var(--edusec-text-primary)]">
                      Evidence note
                    </div>
                    <ul className="mt-1.5 space-y-1 text-[14px] text-[var(--edusec-text-secondary)]">
                      {explanation.evidenceNotes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            </div>

            {/* Recommended Action */}
            <section className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--edusec-border)] pb-3">
                <div className="flex items-center gap-2">
                  <ListChecks className="h-5 w-5 text-[var(--edusec-text-secondary)]" />
                  <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    Recommended action
                  </h2>
                </div>
                <span className="text-[13px] text-[var(--edusec-text-secondary)]">
                  {explanation.recommendedAction.steps.length} verification &amp; containment steps
                </span>
              </div>

              <p className="mt-4 text-[14px] text-[var(--edusec-text-secondary)]">
                {explanation.recommendedAction.disclaimer}
              </p>

              <ol className="mt-4 list-decimal space-y-4 pl-5 text-[15px] leading-relaxed text-[var(--edusec-text-primary)]">
                {explanation.recommendedAction.steps.map((step) => (
                  <li key={step.step} className="pl-1">
                    <div className="font-medium text-[var(--edusec-text-primary)]">{step.title}</div>
                    <p className="mt-0.5 text-[14px] leading-relaxed text-[var(--edusec-text-secondary)]">
                      {step.detail}
                    </p>
                  </li>
                ))}
              </ol>
            </section>

            {/* Prevention */}
            <section className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--edusec-border)] pb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-[var(--edusec-text-secondary)]" />
                  <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    Prevention
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('technical')}
                  className="text-[14px] font-medium text-[var(--edusec-text-primary)] underline-offset-4 hover:underline cursor-pointer"
                >
                  Inspect Technical Details &amp; Raw Evidence
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
                {explanation.prevention.map((tip, idx) => (
                  <div
                    key={idx}
                    className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-4"
                  >
                    <h3 className="text-[15px] font-medium text-[var(--edusec-text-primary)]">
                      {tip.title}
                    </h3>
                    <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--edusec-text-secondary)]">
                      {tip.detail}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {activeAlert && explanation && ev && activeTab === 'technical' && (
          <div
            id="alert-panel-technical"
            role="tabpanel"
            aria-labelledby="alert-tab-technical"
            className="space-y-6"
          >
            {/* Structured Technical Attributes */}
            <section className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <FileCode2 className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
                  <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    Technical Details &amp; Detection Evidence
                  </h2>
                </div>
                <span className="font-mono text-[13px] text-[var(--edusec-text-secondary)]">
                  Rule {ev.ruleId}
                </span>
              </div>

              <dl className="grid grid-cols-1 divide-y sm:grid-cols-2 lg:grid-cols-3 sm:divide-x divide-[var(--edusec-border)]">
                <div className="px-5 py-4">
                  <dt className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">Alert ID</dt>
                  <dd className="mt-1 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)] break-all">
                    {activeAlert.id}
                  </dd>
                </div>

                <div className="px-5 py-4">
                  <dt className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">Rule ID</dt>
                  <dd className="mt-1 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
                    {activeAlert.rule_id}
                  </dd>
                </div>

                <div className="px-5 py-4">
                  <dt className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">Severity &amp; Status</dt>
                  <dd className="mt-1.5 flex items-center gap-2">
                    <SeverityBadge severity={activeAlert.severity} size="sm" />
                    <StatusBadge status={activeAlert.status} />
                  </dd>
                </div>

                <div className="px-5 py-4">
                  <dt className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">Source IP</dt>
                  <dd className="mt-1 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
                    {ev.sourceIp ?? 'Not recorded'}
                  </dd>
                </div>

                <div className="px-5 py-4">
                  <dt className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    Affected Usernames
                  </dt>
                  <dd className="mt-1 text-[14px] text-[var(--edusec-text-primary)] break-words">
                    {ev.affectedUsernames.length > 0
                      ? ev.affectedUsernames.join(', ')
                      : 'Not recorded'}
                  </dd>
                </div>

                <div className="px-5 py-4">
                  <dt className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    Failure Count / Threshold
                  </dt>
                  <dd className="mt-1 tabular-nums text-[14px] font-medium text-[var(--edusec-text-primary)]">
                    {ev.failedCount !== null ? ev.failedCount : 'Not recorded'}
                    {ev.threshold !== null ? ` (threshold: ${ev.threshold})` : ''}
                  </dd>
                </div>

                <div className="px-5 py-4">
                  <dt className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    Detection Window Duration
                  </dt>
                  <dd className="mt-1 text-[14px] text-[var(--edusec-text-primary)]">
                    {ev.windowDurationLabel ?? 'Not recorded'}
                  </dd>
                </div>

                <div className="px-5 py-4">
                  <dt className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    Window Start / End (IST)
                  </dt>
                  <dd className="mt-1 font-mono text-[13px] text-[var(--edusec-text-primary)] space-y-0.5">
                    {ev.windowStartIst || ev.windowEndIst ? (
                      <>
                        <div>Start: {ev.windowStartIst ?? '—'} IST</div>
                        <div>End: {ev.windowEndIst ?? '—'} IST</div>
                      </>
                    ) : (
                      <span>Not recorded</span>
                    )}
                  </dd>
                </div>

                <div className="px-5 py-4">
                  <dt className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    Detected Timestamp
                  </dt>
                  <dd className="mt-1 font-mono text-[13px] text-[var(--edusec-text-primary)] space-y-0.5">
                    <div>{ev.createdAtIst} IST</div>
                    <div className="text-[var(--edusec-text-secondary)]">UTC: {ev.createdAtUtc}</div>
                  </dd>
                </div>
              </dl>

              {activeAlert.description && (
                <div className="border-t border-[var(--edusec-border)] px-5 py-4">
                  <div className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    Rule Description
                  </div>
                  <p className="mt-1 text-[14px] leading-relaxed text-[var(--edusec-text-primary)]">
                    {activeAlert.description}
                  </p>
                </div>
              )}

              {ev.successfulEventId && (
                <div className="border-t border-[var(--edusec-border)] px-5 py-4">
                  <div className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    Successful Authentication Reference (NG-AUTH-002)
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-4 text-[14px] text-[var(--edusec-text-primary)]">
                    <span>
                      Username: <strong className="font-medium">{ev.successfulUsername ?? '—'}</strong>
                    </span>
                    <span className="font-mono text-[13px]">
                      Event ID: {ev.successfulEventId}
                    </span>
                    {ev.successfulTimestampIst && (
                      <span className="font-mono text-[13px] text-[var(--edusec-text-secondary)]">
                        {ev.successfulTimestampIst} IST
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Deduplication Fingerprint */}
              <div className="border-t border-[var(--edusec-border)] px-5 py-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                    <Fingerprint className="h-4 w-4" />
                    <span>Deduplication Fingerprint (SHA-256)</span>
                  </div>
                  {ev.fingerprint && (
                    <button
                      type="button"
                      onClick={() => handleCopy('fingerprint', ev.fingerprint!)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2.5 text-[13px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors cursor-pointer"
                    >
                      {copiedKey === 'fingerprint' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy Fingerprint</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
                <div className="mt-2 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-3.5 py-2.5 font-mono text-[13px] text-[var(--edusec-text-primary)] break-all">
                  {activeAlert.fingerprint || 'Not recorded'}
                </div>
              </div>
            </section>

            {/* Correlated Event IDs */}
            <section className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                    Correlated Event IDs ({ev.relatedEventIds.length})
                  </h2>
                </div>
                {ev.relatedEventIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleCopy('event-ids', ev.relatedEventIds.join('\n'))}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[13px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors cursor-pointer"
                  >
                    {copiedKey === 'event-ids' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Copied IDs</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy Event IDs</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="p-5">
                {ev.relatedEventIds.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {ev.relatedEventIds.map((eventId) => {
                      const isSuccessEvent = ev.successfulEventId === eventId;
                      return (
                        <div
                          key={eventId}
                          className="flex items-center justify-between gap-2 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-3 py-2 font-mono text-[13px] text-[var(--edusec-text-primary)]"
                        >
                          <span className="truncate">{eventId}</span>
                          {isSuccessEvent && (
                            <span className="shrink-0 rounded-[4px] border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 font-sans text-[13px] font-medium text-emerald-800 dark:text-emerald-300">
                              Success
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[14px] text-[var(--edusec-text-secondary)]">
                    No correlated security event IDs are attached to this alert.
                  </p>
                )}
              </div>
            </section>

            {/* Raw Evidence Payload JSON */}
            <section className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-5 py-3.5">
                <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                  Raw Evidence JSON
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    handleCopy('raw-evidence', JSON.stringify(activeAlert.evidence || {}, null, 2))
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[13px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors cursor-pointer"
                >
                  {copiedKey === 'raw-evidence' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Copied JSON</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Evidence JSON</span>
                    </>
                  )}
                </button>
              </div>

              <div className="p-5">
                <pre className="max-h-96 overflow-auto rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-4 font-mono text-[13px] leading-relaxed text-[var(--edusec-text-primary)]">
                  {JSON.stringify(activeAlert.evidence || {}, null, 2)}
                </pre>
              </div>
            </section>
          </div>
        )}
      </div>
    </InvestigationWorkspaceShell>
  );
};
