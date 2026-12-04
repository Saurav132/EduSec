import React, { useState, useMemo } from 'react';
import {
  Search,
  Terminal,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Database,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import type { SecurityEvent } from '../../types';
import { OutcomeBadge } from '../common/OutcomeBadge';
import { SecurityEventInvestigationWorkspace } from './SecurityEventInvestigationWorkspace';
import { formatIstDateTime, parseDate } from '../../utils/dateUtils';

interface EventsViewProps {
  events: SecurityEvent[];
  totalEvents: number;
  loading: boolean;
  error: string | null;
  page: number;
  pageSize: number;
  onPageChange: (newPage: number) => void;
  onPageSizeChange: (newSize: number) => void;
  onRefresh: () => void;
  selectedEventId: string | null;
  selectedEventInitial?: SecurityEvent | null;
  onSelectEvent: (event: SecurityEvent | null) => void;
}

export const EventsView: React.FC<EventsViewProps> = ({
  events,
  totalEvents,
  loading,
  error,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  onRefresh,
  selectedEventId,
  selectedEventInitial = null,
  onSelectEvent,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<string>('all');
  const [eventTypeFilter, setEventTypeFilter] = useState<string>('all');

  const activeEvent = useMemo(() => {
    if (!selectedEventId) return null;
    if (selectedEventInitial && selectedEventInitial.id === selectedEventId) {
      return selectedEventInitial;
    }
    return events.find((e) => e.id === selectedEventId) || null;
  }, [events, selectedEventId, selectedEventInitial]);

  // Available unique event types on current page for quick filter
  const eventTypes = useMemo(() => {
    const set = new Set<string>();
    events.forEach((e) => {
      if (e.event_type) set.add(e.event_type);
    });
    return Array.from(set).sort();
  }, [events]);

  // Client-side filtering of current page
  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      // Outcome filter
      if (outcomeFilter !== 'all' && ev.outcome !== outcomeFilter) {
        return false;
      }
      // Event Type filter
      if (eventTypeFilter !== 'all' && ev.event_type !== eventTypeFilter) {
        return false;
      }
      // Search term
      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase();
        const matchesUser = ev.username?.toLowerCase().includes(query) ?? false;
        const matchesIp = ev.source_ip?.toLowerCase().includes(query) ?? false;
        const matchesType = ev.event_type?.toLowerCase().includes(query) ?? false;
        const matchesAsset = ev.asset_id?.toLowerCase().includes(query) ?? false;
        const matchesId = ev.id?.toLowerCase().includes(query) ?? false;
        return matchesUser || matchesIp || matchesType || matchesAsset || matchesId;
      }
      return true;
    });
  }, [events, searchTerm, outcomeFilter, eventTypeFilter]);

  const totalPages = Math.max(1, Math.ceil(totalEvents / pageSize));
  const isFiltered = searchTerm.trim() !== '' || outcomeFilter !== 'all' || eventTypeFilter !== 'all';

  return (
    <div className="space-y-5">
      {/* Full-Page Security Event Investigation Workspace */}
      {selectedEventId && (
        <SecurityEventInvestigationWorkspace
          key={selectedEventId}
          eventId={selectedEventId}
          initialEvent={activeEvent}
          onClose={() => onSelectEvent(null)}
        />
      )}

      {/* Header & Controls */}
      <div className="space-y-4 border-b border-[var(--edusec-border)] pb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[26px] font-medium tracking-tight text-[var(--edusec-text-primary)] leading-[1.25]">
              Security Events
            </h1>
            <p className="mt-1 text-[14px] text-[var(--edusec-text-secondary)]">
              Ingested raw security telemetry and audit logs
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-3 text-[13px] font-medium text-[var(--edusec-text-primary)] tabular-nums">
              <Database className="h-4 w-4 text-[var(--edusec-text-secondary)]" />
              <span>{totalEvents} total</span>
            </span>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 text-[var(--edusec-text-secondary)] ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Filters and search row */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Search bar */}
          <div className="relative sm:col-span-6">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--edusec-text-secondary)]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by user, source IP, event type, asset..."
              className="h-9 w-full rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] pr-3 pl-9 text-[14px] text-[var(--edusec-text-primary)] placeholder:text-[var(--edusec-text-secondary)] focus:border-[var(--edusec-text-primary)] focus:outline-hidden"
            />
          </div>

          {/* Outcome Filter */}
          <div className="relative sm:col-span-3">
            <select
              value={outcomeFilter}
              onChange={(e) => setOutcomeFilter(e.target.value)}
              className="h-9 w-full rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] text-[var(--edusec-text-primary)] focus:border-[var(--edusec-text-primary)] focus:outline-hidden"
            >
              <option value="all">All Outcomes</option>
              <option value="success">Success only</option>
              <option value="failure">Failure only</option>
              <option value="unknown">Unknown</option>
            </select>
          </div>

          {/* Event Type Filter */}
          <div className="relative sm:col-span-3">
            <select
              value={eventTypeFilter}
              onChange={(e) => setEventTypeFilter(e.target.value)}
              className="h-9 w-full rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] text-[var(--edusec-text-primary)] focus:border-[var(--edusec-text-primary)] focus:outline-hidden"
            >
              <option value="all">All Event Types</option>
              {eventTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Filter status banner explaining page scope */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[14px] text-[var(--edusec-text-secondary)]">
          <div>
            {isFiltered ? (
              <span className="text-[var(--edusec-text-primary)]">
                Filtered: showing <strong>{filteredEvents.length}</strong> of{' '}
                <strong>{events.length}</strong> events on this page ({totalEvents} total).
              </span>
            ) : (
              <span>
                Showing <strong>{events.length}</strong> events on page {page + 1} of {totalPages}.
              </span>
            )}
          </div>

          {isFiltered && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setOutcomeFilter('all');
                setEventTypeFilter('all');
              }}
              className="text-[14px] font-medium text-[var(--edusec-text-primary)] underline-offset-2 hover:underline cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="flex items-center gap-3 rounded-[6px] border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 p-3.5 text-[14px] text-red-900 dark:text-red-200">
          <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Events Table */}
      <div className="overflow-hidden rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
        {loading ? (
          <div className="space-y-3 p-6">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-11 w-full animate-pulse rounded-[4px] bg-[var(--edusec-bg-secondary)]" />
            ))}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center bg-[var(--edusec-bg-secondary)]">
            <Terminal className="h-8 w-8 text-[var(--edusec-text-secondary)] mb-3" />
            <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)]">No Events Found</h2>
            <p className="mt-1 max-w-sm text-[14px] text-[var(--edusec-text-secondary)]">
              {isFiltered
                ? 'No events match the current search/filter criteria on this page.'
                : 'No security events exist in the database.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[14px]">
              <thead>
                <tr className="border-b border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] text-[13px] text-[var(--edusec-text-secondary)]">
                  <th className="py-3 px-4 font-medium">Outcome</th>
                  <th className="py-3 px-4 font-medium">Event Type</th>
                  <th className="py-3 px-4 font-medium">User</th>
                  <th className="py-3 px-4 font-medium">Source IP</th>
                  <th className="py-3 px-4 font-medium">Asset ID</th>
                  <th className="py-3 px-4 font-medium">Timestamp (IST)</th>
                  <th className="py-3 px-4 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--edusec-border)]">
                {filteredEvents.map((event) => {
                  const evDate = parseDate(event.timestamp || event.created_at);
                  const formattedIst = formatIstDateTime(evDate);
                  const formattedUtc = evDate ? evDate.toUTCString().replace('GMT', 'UTC') : '—';

                  return (
                    <tr
                      key={event.id}
                      className="group transition-colors hover:bg-[var(--edusec-bg-secondary)]"
                    >
                      <td className="py-3 px-4">
                        <OutcomeBadge outcome={event.outcome} />
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
                          {event.event_type}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[14px] font-medium text-[var(--edusec-text-primary)]">
                        {event.username || (
                          <span className="text-[var(--edusec-text-secondary)] italic">None</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[13px] text-[var(--edusec-text-secondary)]">
                        {event.source_ip || (
                          <span className="text-[var(--edusec-text-secondary)] italic">None</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[13px] text-[var(--edusec-text-secondary)]">
                        {event.asset_id || '—'}
                      </td>
                      <td
                        className="py-3 px-4 font-mono text-[13px] text-[var(--edusec-text-secondary)] cursor-help"
                        title={`UTC: ${formattedUtc}`}
                      >
                        {formattedIst}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectEvent(event)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] transition-colors hover:bg-[var(--edusec-bg-secondary)] cursor-pointer"
                          title="Inspect security event investigation workspace"
                        >
                          <span>Inspect</span>
                          <ExternalLink className="h-3.5 w-3.5 text-[var(--edusec-text-secondary)]" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-4 py-3 text-[14px] text-[var(--edusec-text-secondary)]">
          <div className="flex items-center gap-3">
            <span>
              Page <strong className="text-[var(--edusec-text-primary)]">{page + 1}</strong> of{' '}
              <strong className="text-[var(--edusec-text-primary)]">{totalPages}</strong>
            </span>
            <div className="flex items-center gap-1.5">
              <span>Show</span>
              <select
                value={pageSize}
                onChange={(e) => onPageSizeChange(Number(e.target.value))}
                className="h-8 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-2 text-[14px] text-[var(--edusec-text-primary)] focus:outline-hidden"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
              <span>per page</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => onPageChange(Math.max(0, page - 1))}
              disabled={page === 0 || loading}
              className="flex h-8 items-center gap-1 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Previous</span>
            </button>
            <button
              onClick={() => onPageChange(page + 1)}
              disabled={page >= totalPages - 1 || loading}
              className="flex h-8 items-center gap-1 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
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
