import React, { useState } from 'react';
import {
  FolderKanban,
  Search,
  Plus,
  RefreshCw,
  Filter,
  Eye,
  AlertTriangle,
  Layers,
  ChevronLeft,
  ChevronRight,
  Info,
  RotateCcw,
} from 'lucide-react';
import type { Incident } from '../../types';

import { SeverityBadge } from '../common/SeverityBadge';
import { IncidentStatusBadge } from './IncidentStatusBadge';
import { IncidentInvestigationWorkspace } from './IncidentInvestigationWorkspace';
import { CreateIncidentModal } from './CreateIncidentModal';
import { formatIstDateTime, formatIstDate } from '../../utils/dateUtils';

interface IncidentsViewProps {
  incidents: Incident[];
  totalIncidents: number;
  loading: boolean;
  error: string | null;
  source: 'live_backend' | 'development_fixture';
  statusFilter: string;
  severityFilter: string;
  onStatusFilterChange: (st: string) => void;
  onSeverityFilterChange: (sev: string) => void;
  page: number;
  pageSize: number;
  onPageChange: (newPage: number) => void;
  onRefresh: () => void;
  onResetFixtures?: () => void;
  selectedIncidentId: string | null;
  onSelectIncidentId: (id: string | null) => void;
  onIncidentCreated: (incident: Incident) => void;
  onIncidentUpdated: (incident: Incident) => void;
  onOpenAlertInTab?: (alertId: string) => void;
  createModalOpen: boolean;
  onCreateModalOpenChange: (open: boolean) => void;
  preSelectedAlertIds?: string[];
}

export const IncidentsView: React.FC<IncidentsViewProps> = ({
  incidents,
  totalIncidents,
  loading,
  error,
  source,
  statusFilter,
  severityFilter,
  onStatusFilterChange,
  onSeverityFilterChange,
  page,
  pageSize,
  onPageChange,
  onRefresh,
  onResetFixtures,
  selectedIncidentId,
  onSelectIncidentId,
  onIncidentCreated,
  onIncidentUpdated,
  onOpenAlertInTab,
  createModalOpen,
  onCreateModalOpenChange,
  preSelectedAlertIds = [],
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [showFixtureBanner, setShowFixtureBanner] = useState(true);

  // Filter incidents locally by search term
  const displayedIncidents = incidents.filter((inc) => {
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase().trim();
    return (
      inc.id.toLowerCase().includes(q) ||
      inc.title.toLowerCase().includes(q) ||
      inc.description.toLowerCase().includes(q) ||
      (inc.assignee && inc.assignee.toLowerCase().includes(q))
    );
  });

  const totalPages = Math.max(1, Math.ceil(totalIncidents / pageSize));
  const activeIncident = incidents.find((i) => i.id === selectedIncidentId) || null;

  // Status metrics counts
  const openCount = incidents.filter((i) => i.status === 'open').length;
  const investigatingCount = incidents.filter((i) => i.status === 'investigating').length;
  const containedCount = incidents.filter((i) => i.status === 'contained').length;
  const resolvedCount = incidents.filter((i) => i.status === 'resolved' || i.status === 'closed').length;

  return (
    <div className="space-y-5">
      {/* Full-Screen Incident Investigation Workspace */}
      {selectedIncidentId && (
        <IncidentInvestigationWorkspace
          key={selectedIncidentId}
          incidentId={selectedIncidentId}
          initialIncident={activeIncident}
          onClose={() => onSelectIncidentId(null)}
          onIncidentUpdated={onIncidentUpdated}
          onOpenAlertInTab={onOpenAlertInTab}
        />
      )}

      {/* Create Incident Modal */}
      <CreateIncidentModal
        isOpen={createModalOpen}
        onClose={() => onCreateModalOpenChange(false)}
        onIncidentCreated={(newInc) => {
          onIncidentCreated(newInc);
          onSelectIncidentId(newInc.id);
        }}
        preSelectedAlertIds={preSelectedAlertIds}
      />

      {/* Notice Banner for Isolated Development Fixtures */}
      {source === 'development_fixture' && showFixtureBanner && (
        <div className="flex items-start justify-between rounded-xl border border-amber-300 bg-amber-50/80 p-4 text-xs text-[#18181B] shadow-xs">
          <div className="flex items-start gap-3">
            <Info className="h-4 w-4 text-[#A16207] shrink-0 mt-0.5" />
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded-xs border border-amber-400 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-[#A16207]">
                  DEMO MODE
                </span>
                <p className="font-semibold text-[#18181B]">
                  Isolated Mock Fixtures Active (Backend Incident APIs Pending)
                </p>
              </div>
              <p className="text-[11px] text-[#71717A] mt-1 leading-relaxed">
                Backend incident APIs (<code>/api/v1/incidents</code>) are currently in development by the backend team. The interface operates in Demo Mode connected to isolated mock fixtures matching the agreed REST contract. Status changes, notes, and incident creations are simulated in your local browser session.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-4">
            {onResetFixtures && (
              <button
                type="button"
                onClick={onResetFixtures}
                className="flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#A16207] hover:bg-amber-100 transition"
                title="Reset fixtures to default sample state"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowFixtureBanner(false)}
              className="text-[#71717A] hover:text-[#18181B] text-xs font-bold p-1"
              title="Dismiss banner"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Top Header & Metrics Strip */}
      <div className="space-y-4 border-b border-[var(--edusec-border)] pb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[26px] font-medium tracking-tight text-[var(--edusec-text-primary)] leading-tight">
              Incidents
            </h1>
            <p className="mt-1 text-[14px] text-[var(--edusec-text-secondary)]">
              Correlate alerts, coordinate containment, and track investigations
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors disabled:opacity-50 cursor-pointer"
              title="Refresh incident list"
            >
              <RefreshCw className={`h-4 w-4 text-[var(--edusec-text-secondary)] ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => onCreateModalOpenChange(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[var(--edusec-accent)] px-3.5 text-[14px] font-medium text-[var(--edusec-accent-text)] hover:bg-[var(--edusec-accent-hover)] transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Create Incident</span>
            </button>
          </div>
        </div>

        {/* Flat Lifecycle Metric Strip */}
        <div className="grid grid-cols-2 rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--edusec-border)]">
          <div className="px-4 py-3">
            <span className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">Open Cases</span>
            <p className="mt-1 tabular-nums text-[22px] font-medium text-amber-700 dark:text-amber-400">{openCount}</p>
          </div>
          <div className="px-4 py-3">
            <span className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">Investigating</span>
            <p className="mt-1 tabular-nums text-[22px] font-medium text-blue-700 dark:text-blue-400">{investigatingCount}</p>
          </div>
          <div className="px-4 py-3">
            <span className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">Contained</span>
            <p className="mt-1 tabular-nums text-[22px] font-medium text-indigo-700 dark:text-indigo-400">{containedCount}</p>
          </div>
          <div className="px-4 py-3">
            <span className="text-[13px] font-medium text-[var(--edusec-text-secondary)]">Resolved / Closed</span>
            <p className="mt-1 tabular-nums text-[22px] font-medium text-emerald-700 dark:text-emerald-400">{resolvedCount}</p>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--edusec-text-secondary)]" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by Incident ID, title, description, or assignee..."
            className="h-9 w-full rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] pl-9 pr-4 text-[14px] text-[var(--edusec-text-primary)] placeholder:text-[var(--edusec-text-secondary)] focus:border-[var(--edusec-text-primary)] focus:outline-hidden"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Filter className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
            <select
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              className="h-9 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] text-[var(--edusec-text-primary)] focus:border-[var(--edusec-text-primary)] focus:outline-hidden"
            >
              <option value="all">All Statuses</option>
              <option value="open">Open</option>
              <option value="investigating">Investigating</option>
              <option value="contained">Contained</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </select>
          </div>

          <select
            value={severityFilter}
            onChange={(e) => onSeverityFilterChange(e.target.value)}
            className="h-9 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] text-[var(--edusec-text-primary)] focus:border-[var(--edusec-text-primary)] focus:outline-hidden"
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          {(searchTerm || statusFilter !== 'all' || severityFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                onStatusFilterChange('all');
                onSeverityFilterChange('all');
              }}
              className="h-9 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-secondary)] hover:bg-[var(--edusec-bg-secondary)] hover:text-[var(--edusec-text-primary)] transition-colors cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Backend / Network Error State */}
      {error && (
        <div className="flex items-center justify-between rounded-[6px] border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-4 text-[14px] text-red-900 dark:text-red-200">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="h-8 rounded-[4px] border border-red-300 dark:border-red-800 bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950/50 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Main Table Card */}
      <div className="overflow-hidden rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[14px] text-[var(--edusec-text-primary)]">
            <thead className="border-b border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] text-[13px] font-medium text-[var(--edusec-text-secondary)]">
              <tr>
                <th scope="col" className="px-5 py-3">
                  Incident ID
                </th>
                <th scope="col" className="px-4 py-3">
                  Title &amp; Triage Scope
                </th>
                <th scope="col" className="px-4 py-3">
                  Severity
                </th>
                <th scope="col" className="px-4 py-3">
                  Status
                </th>
                <th scope="col" className="px-4 py-3">
                  Linked Alerts
                </th>
                <th scope="col" className="px-4 py-3">
                  Assignee
                </th>
                <th scope="col" className="px-4 py-3">
                  Last Updated (IST)
                </th>

                <th scope="col" className="px-5 py-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--edusec-border)]">
              {loading && incidents.length === 0 ? (
                // Loading Skeleton Rows
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="px-5 py-4">
                      <div className="h-4 w-20 rounded bg-[var(--edusec-bg-secondary)]" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="h-4 w-64 rounded bg-[var(--edusec-bg-secondary)]" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="h-5 w-16 rounded bg-[var(--edusec-bg-secondary)]" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="h-5 w-20 rounded bg-[var(--edusec-bg-secondary)]" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="h-4 w-12 rounded bg-[var(--edusec-bg-secondary)]" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="h-4 w-24 rounded bg-[var(--edusec-bg-secondary)]" />
                    </td>
                    <td className="px-4 py-4">
                      <div className="h-4 w-24 rounded bg-[var(--edusec-bg-secondary)]" />
                    </td>
                    <td className="px-5 py-4 text-right">
                      <div className="ml-auto h-6 w-16 rounded bg-[var(--edusec-bg-secondary)]" />
                    </td>
                  </tr>
                ))
              ) : displayedIncidents.length === 0 ? (
                // Empty State
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center bg-[var(--edusec-bg-secondary)]">
                    <FolderKanban className="mx-auto h-10 w-10 text-[var(--edusec-text-secondary)]" />
                    <h4 className="mt-3 text-[18px] font-medium text-[var(--edusec-text-primary)]">
                      No incidents match current filter criteria
                    </h4>
                    <p className="mt-1 text-[14px] text-[var(--edusec-text-secondary)]">
                      Try clearing filters, searching different keywords, or escalate new security alerts.
                    </p>
                    <div className="mt-4 flex justify-center gap-2">
                      {(searchTerm || statusFilter !== 'all' || severityFilter !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchTerm('');
                            onStatusFilterChange('all');
                            onSeverityFilterChange('all');
                          }}
                          className="h-9 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3.5 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] cursor-pointer"
                        >
                          Clear Filters
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onCreateModalOpenChange(true)}
                        className="h-9 rounded-[4px] bg-[var(--edusec-accent)] px-3.5 text-[14px] font-medium text-[var(--edusec-accent-text)] hover:bg-[var(--edusec-accent-hover)] transition-colors cursor-pointer"
                      >
                        Create New Incident
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                displayedIncidents.map((inc) => (
                  <tr
                    key={inc.id}
                    onClick={() => onSelectIncidentId(inc.id)}
                    className="cursor-pointer transition-colors hover:bg-[var(--edusec-bg-secondary)]"
                  >
                    <td className="px-5 py-3.5 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)] whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{inc.id}</span>
                        {inc.is_fixture && (
                          <span
                            className="rounded-[4px] border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[13px] font-medium text-amber-800 dark:text-amber-300"
                            title="Development Fixture"
                          >
                            DEV
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 max-w-sm">
                      <div className="text-[14px] font-medium text-[var(--edusec-text-primary)] truncate">{inc.title}</div>
                      <p className="text-[14px] text-[var(--edusec-text-secondary)] truncate mt-0.5">
                        {inc.description}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <SeverityBadge severity={inc.severity} size="sm" />
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <IncidentStatusBadge status={inc.status} size="sm" />
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--edusec-text-primary)] tabular-nums">
                        <Layers className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                        <span>{inc.alert_ids.length} alerts</span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-[14px] text-[var(--edusec-text-secondary)] whitespace-nowrap">
                      {inc.assignee || 'Unassigned'}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
                        {formatIstDateTime(inc.updated_at)}
                      </div>
                      <div className="font-mono text-[13px] text-[var(--edusec-text-secondary)]">
                        Created: {formatIstDate(inc.created_at)}
                      </div>
                    </td>

                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectIncidentId(inc.id);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 py-1.5 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                        <span>Investigate</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex items-center justify-between border-t border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-5 py-3 text-[14px] text-[var(--edusec-text-secondary)]">
          <div>
            Showing <span className="font-medium text-[var(--edusec-text-primary)]">{displayedIncidents.length}</span> of{' '}
            <span className="font-medium text-[var(--edusec-text-primary)]">{totalIncidents}</span> total incidents
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => onPageChange(page - 1)}
              className="flex items-center gap-1 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 py-1.5 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Previous</span>
            </button>
            <span className="tabular-nums text-[14px] text-[var(--edusec-text-primary)]">
              Page {page + 1} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => onPageChange(page + 1)}
              className="flex items-center gap-1 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 py-1.5 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] disabled:opacity-40 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
