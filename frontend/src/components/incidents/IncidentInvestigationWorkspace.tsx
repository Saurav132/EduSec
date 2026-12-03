import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  Check,
  Clock,
  Copy,
  FolderKanban,
  Layers,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react';

import type { Alert, Incident, IncidentStatus, SecurityEvent } from '../../types';
import { apiClient } from '../../api/client';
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

  // Escape closes status menu first, or returns to Incidents list
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (statusMenuOpen) {
          setStatusMenuOpen(false);
          setTargetStatus(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, statusMenuOpen]);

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

  return (
    <div
      className="fixed inset-y-0 right-0 left-0 lg:left-64 z-40 flex flex-col bg-[#FAFAF8] text-[#18181B] overflow-x-hidden"
      role="region"
      aria-label={`Incident Investigation Workspace ${incidentId}`}
    >
      {/* Level 1: Incident Identity Header */}
      <header className="sticky top-0 z-30 border-b border-[#E4E4E7] bg-white">
        <div className="mx-auto max-w-[1440px] px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            {/* Left: Back navigation + Incident Identity */}
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-semibold text-[#18181B] hover:border-[#FACC15] hover:bg-[#FEF3C7] transition"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-[#A16207]" />
                <span>Back to Incidents</span>
              </button>

              <div className="hidden h-7 w-px bg-[#E4E4E7] sm:block" aria-hidden="true" />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] bg-zinc-50 px-2 py-0.5 font-mono text-xs font-bold text-[#18181B]">
                    <FolderKanban className="h-3 w-3 text-[#A16207]" />
                    <span>{incidentId}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(incidentId, 'header-id')}
                    className="rounded border border-[#E4E4E7] p-1 text-[#71717A] hover:bg-zinc-100 hover:text-[#18181B]"
                    title="Copy Incident ID"
                    aria-label="Copy Incident ID"
                  >
                    {copiedKey === 'header-id' ? (
                      <Check className="h-3 w-3 text-emerald-600" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                  {incident?.is_fixture && (
                    <span
                      className="rounded-xs border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#A16207]"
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
                      className="inline-flex items-center gap-1 text-xs text-[#71717A]"
                      title={detectionUtc ? `UTC: ${detectionUtc}` : undefined}
                    >
                      <Clock className="h-3.5 w-3.5 text-[#A16207]" />
                      <span>{linkedAlerts.length > 0 ? 'Detected' : 'Created'}:</span>
                      <span className="font-mono font-medium text-[#18181B]">
                        {formatIstDateTime(detectionTimestamp)}
                      </span>
                    </span>
                  )}
                </div>

                <h1 className="mt-1.5 text-base font-bold tracking-tight text-[#18181B] sm:text-lg leading-snug break-words">
                  {incident?.title || 'Loading Incident...'}
                </h1>
              </div>
            </div>

            {/* Right: Status Transition + Close */}
            <div className="flex shrink-0 items-center gap-2">
              {incident && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setStatusMenuOpen(!statusMenuOpen)}
                    className="flex items-center gap-1.5 rounded-lg border border-[#EAB308] bg-[#FACC15] hover:bg-[#EAB308] px-3 py-1.5 text-xs font-semibold text-[#18181B] transition"
                  >
                    <span>Change Status</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>

                  {statusMenuOpen && (
                    <div className="absolute right-0 top-full mt-1.5 z-30 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-[#E4E4E7] bg-white p-3 shadow-md">
                      <div className="text-[11px] font-semibold text-[#71717A] uppercase mb-2">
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
                            className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs text-left transition ${
                              st === incident.status
                                ? 'bg-zinc-100 font-semibold text-[#71717A] cursor-default'
                                : 'hover:bg-zinc-50 text-[#18181B]'
                            }`}
                          >
                            <span className="capitalize">{st}</span>
                            {st === incident.status && (
                              <span className="text-[10px] text-[#71717A]">Active</span>
                            )}
                          </button>
                        ))}
                      </div>

                      {targetStatus && (
                        <div className="mt-3 border-t border-[#E4E4E7] pt-2.5 space-y-2">
                          <div className="text-[11px] font-semibold text-[#18181B]">
                            Transition to{' '}
                            <span className="capitalize font-bold text-[#A16207]">
                              {targetStatus}
                            </span>
                          </div>
                          <input
                            type="text"
                            value={statusNote}
                            onChange={(e) => setStatusNote(e.target.value)}
                            placeholder="Reason / action note (optional)..."
                            className="w-full rounded-md border border-[#E4E4E7] bg-white px-2 py-1 text-xs text-[#18181B] focus:border-[#FACC15] focus:outline-hidden"
                          />
                          <div className="flex justify-end gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setTargetStatus(null);
                                setStatusMenuOpen(false);
                              }}
                              className="rounded-md border border-[#E4E4E7] px-2 py-1 text-[11px] text-[#71717A] hover:bg-zinc-100"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={updatingStatus}
                              onClick={() => handleExecuteStatusChange(targetStatus)}
                              className="rounded-md border border-[#EAB308] bg-[#FACC15] px-2.5 py-1 text-[11px] font-semibold text-[#18181B] hover:bg-[#EAB308]"
                            >
                              {updatingStatus ? 'Updating...' : 'Confirm'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#E4E4E7] bg-white p-1.5 text-[#71717A] hover:bg-zinc-100 hover:text-[#18181B]"
                aria-label="Close investigation workspace"
                title="Close investigation workspace (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Scrollable Workspace Content */}
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1440px] space-y-8 px-4 py-6 sm:px-6 lg:px-8">
          {loading && !incident && (
            <div className="space-y-4 py-6">
              <div className="h-8 w-1/3 animate-pulse rounded-md bg-zinc-200" />
              <div className="h-28 animate-pulse rounded-xl bg-zinc-200" />
              <div className="h-48 animate-pulse rounded-xl bg-zinc-200" />
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {incident && (
            <>
              {/* Level 2: Quiet Incident Summary Strip */}
              <section
                aria-label="Incident summary"
                className="rounded-xl border border-[#E4E4E7] bg-white px-5 py-4 space-y-3"
              >
                <p className="text-sm text-[#52525B] leading-relaxed max-w-4xl">
                  {incident.description}
                </p>

                <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#E4E4E7] pt-3 text-xs">
                  {extracted && extracted.hostnames.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <dt className="font-medium text-[#71717A]">Affected Asset:</dt>
                      <dd className="font-mono font-semibold text-[#18181B] break-all">
                        {extracted.hostnames.join(', ')}
                      </dd>
                    </div>
                  )}

                  {extracted && extracted.sourceIps.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <dt className="font-medium text-[#71717A]">Source IP:</dt>
                      <dd className="font-mono font-semibold text-[#A16207] break-all">
                        {extracted.sourceIps.join(', ')}
                      </dd>
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <dt className="font-medium text-[#71717A]">Linked Alerts:</dt>
                    <dd className="font-mono font-semibold text-[#18181B]">
                      {incident.alert_ids.length}
                    </dd>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <dt className="font-medium text-[#71717A]">Assignee:</dt>
                    <dd className="font-medium text-[#18181B]">
                      {incident.assignee || 'Unassigned'}
                    </dd>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <dt className="font-medium text-[#71717A]">Last Updated:</dt>
                    <dd className="font-mono text-[#18181B]">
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
                  <Layers className="h-4 w-4 text-[#A16207]" />
                  <h2 className="text-sm font-semibold text-[#18181B]">
                    Supporting Evidence
                  </h2>
                </div>

                <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                  <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
                      <div className="flex items-center gap-2">
                        <ShieldAlert className="h-4 w-4 text-[#DC2626]" />
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#18181B]">
                          Linked Alerts
                        </h3>
                      </div>
                      <span className="rounded-md border border-[#E4E4E7] bg-zinc-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#71717A]">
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

                  <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-3">
                      <div className="flex items-center gap-2">
                        <Terminal className="h-4 w-4 text-[#A16207]" />
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#18181B]">
                          Supporting Events
                        </h3>
                      </div>
                      <span className="rounded-md border border-[#E4E4E7] bg-zinc-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#71717A]">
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
                <div className="border-t border-[#E4E4E7] pt-6">
                  <h2 className="text-sm font-semibold text-[#18181B]">
                    Response &amp; Case Activity
                  </h2>
                  <p className="mt-0.5 text-xs text-[#71717A]">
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
      </main>
    </div>
  );
};
