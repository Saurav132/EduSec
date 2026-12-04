import React, { useState } from 'react';
import { Terminal, Copy, Check, Clock } from 'lucide-react';

import type { SecurityEvent } from '../../types';
import { OutcomeBadge } from '../common/OutcomeBadge';
import { formatIstDateTime, parseDate } from '../../utils/dateUtils';

interface SupportingEventsSectionProps {
  events: SecurityEvent[];
  totalCorrelatedEventIdsCount: number;
  loading: boolean;
}

export const SupportingEventsSection: React.FC<SupportingEventsSectionProps> = ({
  events,
  totalCorrelatedEventIdsCount,
  loading,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (loading) {
    return (
      <div className="space-y-2.5 py-2">
        <div className="h-12 animate-pulse rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)]" />
        <div className="h-12 animate-pulse rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)]" />
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className="rounded-[6px] border border-dashed border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-6 text-center">
        <Terminal className="mx-auto h-7 w-7 text-[var(--edusec-text-secondary)]" />
        <p className="mt-2 text-[14px] font-medium text-[var(--edusec-text-primary)]">
          {totalCorrelatedEventIdsCount > 0
            ? 'Supporting event records could not be retrieved'
            : 'No supporting events linked'}
        </p>
        <p className="mt-0.5 text-[13px] text-[var(--edusec-text-secondary)]">
          {totalCorrelatedEventIdsCount > 0
            ? `${totalCorrelatedEventIdsCount} event ID(s) are referenced by linked alerts, but detailed records were not returned by the backend.`
            : 'Events will appear here when linked alerts reference underlying security telemetry.'}
        </p>
      </div>
    );
  }

  const hasAnyIp = events.some((e) => Boolean(e.source_ip));
  const hasAnyUser = events.some((e) => Boolean(e.username));
  const hasAnyAsset = events.some((e) => Boolean(e.asset_id));

  return (
    <div className="space-y-3">
      {totalCorrelatedEventIdsCount > events.length && (
        <div className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-3 py-2 text-[13px] text-[var(--edusec-text-secondary)]">
          Showing {events.length} of {totalCorrelatedEventIdsCount} referenced event ID(s).
        </div>
      )}

      <div className="overflow-x-auto rounded-[6px] border border-[var(--edusec-border)]">
        <table className="w-full text-left text-[14px] text-[var(--edusec-text-primary)]">
          <thead className="border-b border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] text-[13px] font-medium text-[var(--edusec-text-secondary)]">
            <tr>
              <th scope="col" className="px-3 py-2.5">
                Event Time (IST)
              </th>
              <th scope="col" className="px-3 py-2.5">
                Type &amp; Outcome
              </th>
              {hasAnyIp && (
                <th scope="col" className="px-3 py-2.5">
                  Source IP
                </th>
              )}
              {hasAnyUser && (
                <th scope="col" className="px-3 py-2.5">
                  Username
                </th>
              )}
              {hasAnyAsset && (
                <th scope="col" className="px-3 py-2.5">
                  Asset
                </th>
              )}
              <th scope="col" className="px-3 py-2.5 text-right">
                Event ID
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
            {events.map((ev) => {
              const utcStr = parseDate(ev.timestamp)?.toUTCString().replace('GMT', 'UTC') || '';
              return (
                <tr key={ev.id} className="hover:bg-[var(--edusec-bg-secondary)] transition-colors">
                  <td
                    className="px-3 py-2.5 whitespace-nowrap"
                    title={utcStr ? `UTC: ${utcStr}` : undefined}
                  >
                    <div className="flex items-center gap-1.5 font-mono text-[13px] text-[var(--edusec-text-primary)]">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--edusec-text-secondary)]" />
                      <span>{formatIstDateTime(ev.timestamp)}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
                        {ev.event_type}
                      </span>
                      <OutcomeBadge outcome={ev.outcome} />
                    </div>
                  </td>
                  {hasAnyIp && (
                    <td className="px-3 py-2.5 font-mono text-[13px] text-[var(--edusec-text-primary)] whitespace-nowrap">
                      {ev.source_ip || '—'}
                    </td>
                  )}
                  {hasAnyUser && (
                    <td className="px-3 py-2.5 text-[14px] text-[var(--edusec-text-primary)] whitespace-nowrap">
                      {ev.username || '—'}
                    </td>
                  )}
                  {hasAnyAsset && (
                    <td className="px-3 py-2.5 text-[14px] text-[var(--edusec-text-primary)] whitespace-nowrap">
                      {ev.asset_id || '—'}
                    </td>
                  )}
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleCopy(ev.id)}
                      className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2 py-0.5 font-mono text-[13px] text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)] cursor-pointer"
                      title={`Copy event ID: ${ev.id}`}
                    >
                      <span>{ev.id.slice(0, 8)}...</span>
                      {copiedId === ev.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
