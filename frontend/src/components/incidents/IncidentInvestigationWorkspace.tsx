import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  AlertCircle,
  Check,
  Clock,
  Copy,
  FolderKanban,
  Layers,
  ShieldAlert,
  Terminal,
} from 'lucide-react';

import type { Alert, Incident, IncidentStatus, SecurityEvent } from '../../types';
import { apiClient } from '../../api/client';
import { InvestigationWorkspaceShell } from '../common/InvestigationWorkspaceShell';
import { SeverityBadge } from '../common/SeverityBadge';
import { IncidentStatusBadge } from './IncidentStatusBadge';
import {
  IncidentExplanationSection,
  type IncidentViewMode,
} from './IncidentExplanationSection';
import { LinkedAlertsSection } from './LinkedAlertsSection';
import { SupportingEventsSection } from './SupportingEventsSection';
import { IncidentTimeline } from './IncidentTimeline';
import { buildIncidentExplanation } from '../../utils/incidentExplanation';
import { formatIstDateTime, parseDate } from '../../utils/dateUtils';

interface IncidentInvestigationWorkspaceProps {
  incidentId: string | null;
  initialIncident?: Incident | null;
  onClose: () => void;
  onIncidentUpdated?: (updated: Incident) => void;
  onOpenAlertInTab?: (alertId: string) => void;
}

export const IncidentInvestigationWorkspace: React.FC<IncidentInvestigationWorkspaceProps> = ({
  incidentId,
  initialIncident,
  onClose,
  onIncidentUpdated,
  onOpenAlertInTab,
}) => {
  const [incident, setIncident] = useState<Incident | null>(initialIncident || null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Status transition state
  const [statusMenuOpen, setStatusMenuOpen] = useState<boolean>(false);
  const [updatingStatus, setUpdatingStatus] = useState<boolean>(false);
  const [statusNote, setStatusNote] = useState<string>('');
  const [targetStatus, setTargetStatus] = useState<IncidentStatus | null>(null);

  // Adding note state (preserved across Simple / Technical view toggles)
  const [addingNote, setAddingNote] = useState<boolean>(false);
  const [draftNoteContent, setDraftNoteContent] = useState<string>('');

  // Simple vs. Technical view state (Simple Explanation is always the default)
  const [viewMode, setViewMode] = useState<IncidentViewMode>('simple');

  // Linked alerts and supporting events
  const [linkedAlerts, setLinkedAlerts] = useState<Alert[]>([]);
  const [unavailableAlertIds, setUnavailableAlertIds] = useState<string[]>([]);
  const [supportingEvents, setSupportingEvents] = useState<SecurityEvent[]>([]);
  const [loadingEvidence, setLoadingEvidence] = useState<boolean>(false);

  // Load fresh incident details when incidentId changes (avoid re-fetching on background list polls)
  useEffect(() => {
    let isMounted = true;

    const fetchDetails = async () => {
      if (!incidentId) {
        if (isMounted) setIncident(null);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const fresh = await apiClient.incidents.getIncidentById(incidentId);
        if (isMounted) {
          setIncident(fresh);
        }
      } catch (err) {
        if (isMounted) {
          setError((err as Error).message || 'Failed to load incident details.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchDetails();

    return () => {
      isMounted = false;
    };
  }, [incidentId]);

  // Fetch linked alerts and bounded supporting events whenever alert_ids change
  const alertIdsJson = JSON.stringify(incident?.alert_ids || []);

  useEffect(() => {
    let isMounted = true;
    const alertIds: string[] = JSON.parse(alertIdsJson);

    const fetchEvidence = async () => {
      if (!incidentId || alertIds.length === 0) {
        if (isMounted) {
          setLinkedAlerts([]);
          setUnavailableAlertIds([]);
          setSupportingEvents([]);
          setLoadingEvidence(false);
        }
        return;
      }

      setLoadingEvidence(true);
      try {
        const alertResults = await Promise.allSettled(
          alertIds.map((id) => apiClient.getAlertById(id))
        );

        const loadedAlerts: Alert[] = [];
        const failedIds: string[] = [];

        alertResults.forEach((res, idx) => {
          if (res.status === 'fulfilled') {
            loadedAlerts.push(res.value);
          } else {
            failedIds.push(alertIds[idx]);
          }
        });

        const eventIdSet = new Set<string>();
        for (const alert of loadedAlerts) {
          for (const eid of alert.related_event_ids || []) {
            if (eid && eventIdSet.size < 20) {
              eventIdSet.add(eid);
            }
          }
        }

        const loadedEvents: SecurityEvent[] = [];
        if (eventIdSet.size > 0) {
          const eventResults = await Promise.allSettled(
            Array.from(eventIdSet).map((eid) => apiClient.getEventById(eid))
          );
          for (const evRes of eventResults) {
            if (evRes.status === 'fulfilled') {
              loadedEvents.push(evRes.value);
            }
          }
          loadedEvents.sort((a, b) => {
            const ta = parseDate(a.timestamp)?.getTime() ?? 0;
            const tb = parseDate(b.timestamp)?.getTime() ?? 0;
            return ta - tb;
          });
        }

        if (isMounted) {
          setLinkedAlerts(loadedAlerts);
          setUnavailableAlertIds(failedIds);
          setSupportingEvents(loadedEvents);
        }
      } finally {
        if (isMounted) {
          setLoadingEvidence(false);
        }
      }
    };

    fetchEvidence();

    return () => {
      isMounted = false;
    };
  }, [incidentId, alertIdsJson]);

  const explanation = useMemo(() => {
    if (!incident) return null;
    return buildIncidentExplanation(incident, linkedAlerts, supportingEvents, {
      unavailableAlertIds,
    });
  }, [incident, linkedAlerts, supportingEvents, unavailableAlertIds]);

  // Determine earliest available detection timestamp (preferring alert detection time if loaded)
  const detectionTimestamp = useMemo(() => {
    const alertTimes = linkedAlerts
      .map((a) => ({ raw: a.created_at, parsed: parseDate(a.created_at) }))
      .filter((item): item is { raw: string; parsed: Date } => item.parsed !== null)
      .sort((a, b) => a.parsed.getTime() - b.parsed.getTime());

    if (alertTimes.length > 0) {
      return alertTimes[0].raw;
    }
    return incident?.created_at || null;
  }, [linkedAlerts, incident?.created_at]);

  // Escape closes status menu first when open (shell closes workspace otherwise)
  useEffect(() => {
    if (!statusMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStatusMenuOpen(false);
        setTargetStatus(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [statusMenuOpen]);

  if (!incidentId) return null;

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleExecuteStatusChange = async (newStatus: IncidentStatus) => {
    if (!incident) return;
    setUpdatingStatus(true);
    try {
      const updated = await apiClient.incidents.updateIncidentStatus(incident.id, {
        status: newStatus,
        note: statusNote.trim() || undefined,
        author: 'Security Analyst',
      });
      setIncident(updated);
      setTargetStatus(null);
      setStatusNote('');
      setStatusMenuOpen(false);
      if (onIncidentUpdated) {
        onIncidentUpdated(updated);
      }
    } catch (err) {
      setError((err as Error).message || 'Failed to update status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleAddNote = async (content: string, author: string) => {
    if (!incident) return;
    setAddingNote(true);
    try {
      await apiClient.incidents.addIncidentNote(incident.id, { content, author });
      const fresh = await apiClient.incidents.getIncidentById(incident.id);
      setIncident(fresh);
      if (onIncidentUpdated) {
        onIncidentUpdated(fresh);
      }
    } catch (err) {
      setError((err as Error).message || 'Failed to add note.');
    } finally {
      setAddingNote(false);
    }
  };

  const allStatuses: IncidentStatus[] = ['open', 'investigating', 'contained', 'resolved', 'closed'];
  const extracted = explanation?.extractedEvidence;
  const detectionUtc = parseDate(detectionTimestamp)?.toUTCString().replace('GMT', 'UTC');

  const headerMeta = (
    <>
      <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2 py-0.5 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
        <FolderKanban className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
        <span>{incidentId}</span>
      </span>
      <button
        type="button"
        onClick={() => handleCopy(incidentId, 'header-id')}
        className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-1 text-[var(--edusec-text-secondary)] hover:bg-[var(--edusec-bg-secondary)] hover:text-[var(--edusec-text-primary)] cursor-pointer"
        title="Copy Incident ID"
        aria-label="Copy Incident ID"
      >
        {copiedKey === 'header-id' ? (
          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </button>
      {incident?.is_fixture && (
        <span
          className="rounded-[4px] border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[13px] font-medium text-amber-800 dark:text-amber-300"
          title="Loaded from local development fixture"
        >
          DEV FIXTURE
        </span>
      )}
      {incident && (
        <>
          <SeverityBadge severity={incident.severity} size="sm" />
          <IncidentStatusBadge status={incident.status} size="sm" />
        </>
      )}
      {detectionTimestamp && (
        <span
          className="inline-flex items-center gap-1 text-[13px] text-[var(--edusec-text-secondary)]"
          title={detectionUtc ? `UTC: ${detectionUtc}` : undefined}
        >
          <Clock className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
          <span>{linkedAlerts.length > 0 ? 'Detected' : 'Created'}:</span>
          <span className="font-mono font-medium text-[var(--edusec-text-primary)]">
            {formatIstDateTime(detectionTimestamp)}
          </span>
        </span>
      )}
    </>
  );

  const headerActions = incident ? (
    <div className="relative">
      <button
        type="button"
        onClick={() => setStatusMenuOpen(!statusMenuOpen)}
        className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[var(--edusec-accent)] px-3.5 text-[14px] font-medium text-[var(--edusec-accent-text)] hover:bg-[var(--edusec-accent-hover)] transition-colors cursor-pointer"
      >
        <span>Change Status</span>
        <ArrowRight className="h-4 w-4" />
      </button>

      {statusMenuOpen && (
        <div className="absolute right-0 top-full mt-1.5 z-30 w-72 max-w-[calc(100vw-2rem)] rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-3.5">
          <div className="text-[13px] font-medium text-[var(--edusec-text-secondary)] uppercase mb-2">
            Select Target Status
          </div>
          <div className="space-y-1">
            {allStatuses.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  if (st === incident.status) {
                    setStatusMenuOpen(false);
                    return;
                  }
                  setTargetStatus(st);
                }}
                className={`flex w-full items-center justify-between rounded-[4px] px-2.5 py-1.5 text-[14px] text-left transition-colors cursor-pointer ${
                  st === incident.status
                    ? 'bg-[var(--edusec-bg-secondary)] font-medium text-[var(--edusec-text-secondary)] cursor-default'
                    : 'hover:bg-[var(--edusec-bg-secondary)] text-[var(--edusec-text-primary)]'
                }`}
              >
                <span className="capitalize">{st}</span>
                {st === incident.status && (
                  <span className="text-[13px] text-[var(--edusec-text-secondary)]">Active</span>
                )}
              </button>
            ))}
          </div>

          {targetStatus && (
            <div className="mt-3 border-t border-[var(--edusec-border)] pt-2.5 space-y-2">
              <div className="text-[13px] font-medium text-[var(--edusec-text-primary)]">
                Transition to{' '}
                <span className="capitalize font-semibold">{targetStatus}</span>
              </div>
              <input
                type="text"
                value={statusNote}
                onChange={(e) => setStatusNote(e.target.value)}
                placeholder="Reason / action note (optional)..."
                className="h-9 w-full rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2.5 text-[14px] text-[var(--edusec-text-primary)] placeholder:text-[var(--edusec-text-secondary)] focus:border-[var(--edusec-text-primary)] focus:outline-hidden"
              />
              <div className="flex justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setTargetStatus(null);
                    setStatusMenuOpen(false);
                  }}
                  className="h-8 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2.5 text-[13px] text-[var(--edusec-text-secondary)] hover:bg-[var(--edusec-bg-secondary)] hover:text-[var(--edusec-text-primary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => handleExecuteStatusChange(targetStatus)}
                  className="h-8 rounded-[4px] bg-[var(--edusec-accent)] px-3 text-[13px] font-medium text-[var(--edusec-accent-text)] hover:bg-[var(--edusec-accent-hover)] cursor-pointer"
                >
                  {updatingStatus ? 'Updating...' : 'Confirm'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  ) : undefined;

  return (
    <InvestigationWorkspaceShell
      ariaLabel={`Incident Investigation Workspace ${incidentId}`}
      backLabel="Back to Incidents"
      title={incident?.title || 'Loading Incident...'}
      headerMeta={headerMeta}
      headerActions={headerActions}
      onClose={onClose}
      showCloseIcon={true}
      closeOnEscape={!statusMenuOpen}
    >
      <div className="mx-auto max-w-[1200px] space-y-8 px-4 py-6 sm:px-8">
        {loading && !incident && (
          <div className="space-y-4 py-6">
            <div className="h-8 w-1/3 animate-pulse rounded bg-[var(--edusec-bg-secondary)]" />
            <div className="h-28 animate-pulse rounded-[6px] bg-[var(--edusec-bg-secondary)]" />
            <div className="h-48 animate-pulse rounded-[6px] bg-[var(--edusec-bg-secondary)]" />
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2.5 rounded-[6px] border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-4 text-[15px] text-red-900 dark:text-red-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <span>{error}</span>
          </div>
        )}

        {incident && (
          <>
            {/* Level 2: Quiet Incident Summary Strip */}
            <section
              aria-label="Incident summary"
              className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-5 py-4 space-y-3"
            >
              <p className="text-[15px] text-[var(--edusec-text-secondary)] leading-relaxed max-w-4xl">
                {incident.description}
              </p>

              <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[var(--edusec-border)] pt-3 text-[13px]">
                {extracted && extracted.hostnames.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <dt className="font-medium text-[var(--edusec-text-secondary)]">
                      Affected Asset:
                    </dt>
                    <dd className="font-mono font-medium text-[var(--edusec-text-primary)] break-all">
                      {extracted.hostnames.join(', ')}
                    </dd>
                  </div>
                )}

                {extracted && extracted.sourceIps.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <dt className="font-medium text-[var(--edusec-text-secondary)]">
                      Source IP:
                    </dt>
                    <dd className="font-mono font-medium text-[var(--edusec-text-primary)] break-all">
                      {extracted.sourceIps.join(', ')}
                    </dd>
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <dt className="font-medium text-[var(--edusec-text-secondary)]">
                    Linked Alerts:
                  </dt>
                  <dd className="tabular-nums font-medium text-[var(--edusec-text-primary)]">
                    {incident.alert_ids.length}
                  </dd>
                </div>

                <div className="flex items-center gap-1.5">
                  <dt className="font-medium text-[var(--edusec-text-secondary)]">Assignee:</dt>
                  <dd className="text-[14px] font-medium text-[var(--edusec-text-primary)]">
                    {incident.assignee || 'Unassigned'}
                  </dd>
                </div>

                <div className="flex items-center gap-1.5">
                  <dt className="font-medium text-[var(--edusec-text-secondary)]">
                    Last Updated:
                  </dt>
                  <dd className="font-mono text-[var(--edusec-text-primary)]">
                    {formatIstDateTime(incident.updated_at)}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Level 3: Investigation (Simple Explanation / Technical Details + Supporting Evidence) */}
            {explanation && (
              <IncidentExplanationSection
                incident={incident}
                explanation={explanation}
                alerts={linkedAlerts}
                unavailableAlertIds={unavailableAlertIds}
                loadingEvidence={loadingEvidence}
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                onOpenAlertInTab={onOpenAlertInTab}
                onAddNote={handleAddNote}
                addingNote={addingNote}
                draftNoteContent={draftNoteContent}
                onDraftNoteContentChange={setDraftNoteContent}
                embedEvidenceSections={false}
              />
            )}

            {/* Level 3 (continued): Supporting Evidence */}
            <section className="space-y-4" aria-label="Supporting evidence">
              <div className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-[var(--edusec-text-secondary)]" />
                <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                  Supporting Evidence
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-5 space-y-3">
                  <div className="flex items-center justify-between border-b border-[var(--edusec-border)] pb-3">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-red-600 dark:text-red-400" />
                      <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-primary)]">
                        Linked Alerts
                      </h3>
                    </div>
                    <span className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2.5 py-0.5 tabular-nums text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                      {incident.alert_ids.length}
                    </span>
                  </div>
                  <LinkedAlertsSection
                    alertIds={incident.alert_ids}
                    preloadedAlerts={linkedAlerts}
                    unavailableAlertIds={unavailableAlertIds}
                    loadingOverride={loadingEvidence}
                    onOpenAlertInTab={onOpenAlertInTab}
                  />
                </div>

                <div className="rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-5 space-y-3">
                  <div className="flex items-center justify-between border-b border-[var(--edusec-border)] pb-3">
                    <div className="flex items-center gap-2">
                      <Terminal className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
                      <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--edusec-text-primary)]">
                        Supporting Events
                      </h3>
                    </div>
                    <span className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2.5 py-0.5 tabular-nums text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                      {supportingEvents.length}
                    </span>
                  </div>
                  <SupportingEventsSection
                    events={supportingEvents}
                    totalCorrelatedEventIdsCount={
                      extracted?.correlatedEventIds.length || 0
                    }
                    loading={loadingEvidence}
                  />
                </div>
              </div>
            </section>

            {/* Level 4: Response & Case Activity */}
            <section className="space-y-4 pb-6" aria-label="Response and case activity">
              <div className="border-t border-[var(--edusec-border)] pt-6">
                <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">
                  Response &amp; Case Activity
                </h2>
                <p className="mt-0.5 text-[14px] text-[var(--edusec-text-secondary)]">
                  Chronological incident timeline and analyst investigation notes
                </p>
              </div>

              <IncidentTimeline
                timeline={incident.timeline || []}
                notes={incident.notes || []}
                onAddNote={handleAddNote}
                addingNote={addingNote}
                draftNoteContent={draftNoteContent}
                onDraftNoteContentChange={setDraftNoteContent}
                layout="split"
              />
            </section>
          </>
        )}
      </div>
    </InvestigationWorkspaceShell>
  );
};
