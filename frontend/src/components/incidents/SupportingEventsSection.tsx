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
        <div className="h-12 animate-pulse rounded-lg border border-[#E4E4E7] bg-zinc-50" />
        <div className="h-12 animate-pulse rounded-lg border border-[#E4E4E7] bg-zinc-50" />
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[#E4E4E7] bg-zinc-50/50 p-6 text-center">
        <Terminal className="mx-auto h-7 w-7 text-[#71717A]" />
        <p className="mt-2 text-xs font-medium text-[#18181B]">
          {totalCorrelatedEventIdsCount > 0
            ? 'Supporting event records could not be retrieved'
            : 'No supporting events linked'}
        </p>
        <p className="mt-0.5 text-[11px] text-[#71717A]">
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
        <div className="rounded-md border border-[#E4E4E7] bg-zinc-50 px-3 py-1.5 text-[11px] text-[#71717A]">
          Showing {events.length} of {totalCorrelatedEventIdsCount} referenced event ID(s).
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-[#E4E4E7]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#E4E4E7] bg-zinc-50 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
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
          <tbody className="divide-y divide-[#E4E4E7] bg-white">
            {events.map((ev) => {
              const utcStr = parseDate(ev.timestamp)?.toUTCString().replace('GMT', 'UTC') || '';
              return (
                <tr key={ev.id} className="hover:bg-zinc-50/70">
                  <td className="px-3 py-2.5 whitespace-nowrap" title={utcStr ? `UTC: ${utcStr}` : undefined}>
                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#18181B]">
                      <Clock className="h-3 w-3 shrink-0 text-[#71717A]" />
                      <span>{formatIstDateTime(ev.timestamp)}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-[#18181B]">
                        {ev.event_type}
                      </span>
                      <OutcomeBadge outcome={ev.outcome} />
                    </div>
                  </td>
                  {hasAnyIp && (
                    <td className="px-3 py-2.5 font-mono text-[11px] text-[#18181B] whitespace-nowrap">
                      {ev.source_ip || '—'}
                    </td>
                  )}
                  {hasAnyUser && (
                    <td className="px-3 py-2.5 font-mono text-[11px] text-[#18181B] whitespace-nowrap">
                      {ev.username || '—'}
                    </td>
                  )}
                  {hasAnyAsset && (
                    <td className="px-3 py-2.5 font-mono text-[11px] text-[#18181B] whitespace-nowrap">
                      {ev.asset_id || '—'}
                    </td>
                  )}
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleCopy(ev.id)}
                      className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] bg-zinc-50 px-2 py-0.5 font-mono text-[10px] text-[#71717A] hover:bg-zinc-100 hover:text-[#18181B]"
                      title={`Copy event ID: ${ev.id}`}
                    >
                      <span>{ev.id.slice(0, 8)}...</span>
                      {copiedId === ev.id ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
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
