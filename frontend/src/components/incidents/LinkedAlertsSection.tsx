import React, { useEffect, useState } from 'react';
import {
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  ExternalLink,
  Layers,
  Fingerprint,
} from 'lucide-react';

import type { Alert } from '../../types';
import { apiClient } from '../../api/client';
import { SeverityBadge } from '../common/SeverityBadge';
import { StatusBadge } from '../common/StatusBadge';
import { formatIstDateTime, parseDate } from '../../utils/dateUtils';

interface LinkedAlertsSectionProps {
  alertIds: string[];
  preloadedAlerts?: Alert[];
  unavailableAlertIds?: string[];
  loadingOverride?: boolean;
  onOpenAlertInTab?: (alertId: string) => void;
}

function buildFallbackAlert(id: string): Alert {
  return {
    id,
    rule_id: 'UNKNOWN',
    title: `Linked Alert (${id.slice(0, 8)}...)`,
    description: 'Detailed alert record not found on backend or in local session.',
    severity: 'medium',
    related_event_ids: [],
    evidence: {},
    fingerprint: null,
    status: 'open',
    created_at: new Date().toISOString(),
  };
}

export const LinkedAlertsSection: React.FC<LinkedAlertsSectionProps> = ({
  alertIds,
  preloadedAlerts,
  unavailableAlertIds = [],
  loadingOverride,
  onOpenAlertInTab,
}) => {
  const isPreloaded = preloadedAlerts !== undefined;
  const [fetchedAlerts, setFetchedAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [expandedAlertId, setExpandedAlertId] = useState<string | null>(() =>
    preloadedAlerts && preloadedAlerts.length === 1 ? preloadedAlerts[0].id : null
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (isPreloaded) {
      return;
    }

    let isMounted = true;

    const fetchLinkedAlerts = async () => {
      if (!alertIds || alertIds.length === 0) {
        if (isMounted) {
          setFetchedAlerts([]);
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      try {
        const loaded = await Promise.all(
          alertIds.map(async (id) => {
            try {
              return await apiClient.getAlertById(id);
            } catch {
              return buildFallbackAlert(id);
            }
          })
        );
        if (isMounted) {
          setFetchedAlerts(loaded);
          // Auto expand first alert if only 1 alert
          if (loaded.length === 1) {
            setExpandedAlertId(loaded[0].id);
          }
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchLinkedAlerts();

    return () => {
      isMounted = false;
    };
  }, [alertIds, isPreloaded]);

  const alerts = isPreloaded
    ? [
        ...preloadedAlerts,
        ...unavailableAlertIds
          .filter((id) => !preloadedAlerts.some((a) => a.id === id))
          .map(buildFallbackAlert),
      ]
    : fetchedAlerts;

  const effectiveLoading = isPreloaded ? Boolean(loadingOverride) : loading;

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  if (effectiveLoading) {
    return (
      <div className="space-y-3 py-4">
        <div className="h-14 animate-pulse rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)]" />
        <div className="h-14 animate-pulse rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)]" />
      </div>
    );
  }

  if (alertIds.length === 0) {
    return (
      <div className="rounded-[6px] border border-dashed border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-6 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-[var(--edusec-text-secondary)]" />
        <p className="mt-2 text-[14px] font-medium text-[var(--edusec-text-primary)]">
          No alerts currently linked
        </p>
        <p className="mt-0.5 text-[13px] text-[var(--edusec-text-secondary)]">
          This incident was created without initial linked alerts or during manual anomaly triage.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {alerts.map((alert) => {
        const isExpanded = expandedAlertId === alert.id;
        const evidenceEntries = Object.entries(alert.evidence || {});
        const sourceIp = alert.evidence && alert.evidence.source_ip ? String(alert.evidence.source_ip) : null;

        return (
          <div
            key={alert.id}
            className="overflow-hidden rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] transition-colors"
          >
            {/* Alert Header Row */}
            <div
              onClick={() => setExpandedAlertId(isExpanded ? null : alert.id)}
              className="flex cursor-pointer items-start justify-between p-3.5 hover:bg-[var(--edusec-bg-secondary)]"
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400">
                  <ShieldAlert className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[13px] font-medium text-[var(--edusec-text-primary)] bg-[var(--edusec-bg-secondary)] px-2 py-0.5 rounded-[4px] border border-[var(--edusec-border)]">
                      {alert.rule_id}
                    </span>
                    {sourceIp && (
                      <span className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2 py-0.5 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
                        <span>IP: {sourceIp}</span>
                      </span>
                    )}
                    <SeverityBadge severity={alert.severity} size="sm" />
                    <StatusBadge status={alert.status} />
                  </div>
                  <h4 className="mt-1 text-[14px] font-medium text-[var(--edusec-text-primary)]">
                    {alert.title}
                  </h4>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[13px] text-[var(--edusec-text-secondary)]">
                    <span>ID: {alert.id.slice(0, 13)}...</span>
                    <span>•</span>
                    <span>IST: {formatIstDateTime(alert.created_at)}</span>
                    <span>•</span>
                    <span>UTC: {parseDate(alert.created_at)?.toUTCString().replace('GMT', 'UTC') || '—'}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCopy(alert.id, `id-${alert.id}`);
                  }}
                  className="rounded-[4px] border border-[var(--edusec-border)] p-1.5 text-[var(--edusec-text-secondary)] hover:bg-[var(--edusec-bg-secondary)] hover:text-[var(--edusec-text-primary)] cursor-pointer"
                  title="Copy alert ID"
                >
                  {copiedKey === `id-${alert.id}` ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
                {onOpenAlertInTab && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenAlertInTab(alert.id);
                    }}
                    className="rounded-[4px] border border-[var(--edusec-border)] p-1.5 text-[var(--edusec-text-secondary)] hover:bg-[var(--edusec-bg-secondary)] hover:text-[var(--edusec-text-primary)] cursor-pointer"
                    title="View in Alerts tab"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  className="rounded-[4px] p-1 text-[var(--edusec-text-secondary)] hover:bg-[var(--edusec-bg-secondary)] hover:text-[var(--edusec-text-primary)] cursor-pointer"
                >
                  {isExpanded ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Expanded Evidence & Supporting Telemetry */}
            {isExpanded && (
              <div className="border-t border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-4 space-y-3.5 text-[14px]">
                <div>
                  <h5 className="text-[13px] font-medium text-[var(--edusec-text-secondary)] uppercase tracking-wider">
                    Alert Description
                  </h5>
                  <p className="mt-1 text-[14px] text-[var(--edusec-text-primary)]">
                    {alert.description}
                  </p>
                </div>

                {/* Evidence Grid */}
                {evidenceEntries.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--edusec-text-secondary)] uppercase tracking-wider">
                      <Layers className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                      <span>Forensic Evidence</span>
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {evidenceEntries.map(([k, val]) => {
                        const valString =
                          typeof val === 'object' ? JSON.stringify(val) : String(val);
                        return (
                          <div
                            key={k}
                            className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-2.5"
                          >
                            <span className="font-mono text-[13px] font-medium text-[var(--edusec-text-secondary)] uppercase">
                              {k.replace(/_/g, ' ')}
                            </span>
                            <p className="mt-0.5 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)] break-all">
                              {valString}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Fingerprint & Related Event IDs */}
                <div className="space-y-2 pt-1">
                  {alert.fingerprint && (
                    <div className="flex items-center justify-between rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-2.5 text-[13px]">
                      <div className="flex items-center gap-2 overflow-hidden">
                        <Fingerprint className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)] shrink-0" />
                        <span className="text-[var(--edusec-text-secondary)]">Fingerprint:</span>
                        <span className="font-mono text-[13px] text-[var(--edusec-text-primary)] truncate">
                          {alert.fingerprint}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(alert.fingerprint || '', `fp-${alert.id}`)}
                        className="ml-2 text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)] cursor-pointer"
                        title="Copy fingerprint"
                      >
                        {copiedKey === `fp-${alert.id}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  )}

                  {alert.related_event_ids && alert.related_event_ids.length > 0 && (
                    <div className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-medium text-[var(--edusec-text-secondary)] uppercase">
                          Supporting Event IDs ({alert.related_event_ids.length})
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {alert.related_event_ids.map((eventId) => (
                          <span
                            key={eventId}
                            className="inline-block rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2 py-0.5 font-mono text-[13px] text-[var(--edusec-text-primary)]"
                            title={eventId}
                          >
                            {eventId.slice(0, 8)}...
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
