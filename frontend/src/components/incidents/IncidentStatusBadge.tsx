import React from 'react';
import { CircleDot, Eye, CheckCheck, Archive, Lock } from 'lucide-react';

import type { IncidentStatus } from '../../types';

interface IncidentStatusBadgeProps {
  status: IncidentStatus | string;
  size?: 'sm' | 'md';
}

export const IncidentStatusBadge: React.FC<IncidentStatusBadgeProps> = ({
  status,
  size = 'sm',
}) => {
  const norm = String(status).toLowerCase();
  const baseSize = size === 'sm' ? 'px-2.5 py-0.5 text-[13px]' : 'px-3 py-1 text-[13px]';
  const iconSize = 'h-3.5 w-3.5';

  switch (norm) {
    case 'open':
      return (
        <span
          className={`inline-flex items-center gap-1.5 rounded-[4px] border border-amber-200 bg-amber-50 font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300 ${baseSize}`}
        >
          <CircleDot className={`${iconSize} shrink-0`} />
          <span className="capitalize">Open</span>
        </span>
      );
    case 'investigating':
      return (
        <span
          className={`inline-flex items-center gap-1.5 rounded-[4px] border border-blue-200 bg-blue-50 font-medium text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300 ${baseSize}`}
        >
          <Eye className={`${iconSize} shrink-0`} />
          <span className="capitalize">Investigating</span>
        </span>
      );
    case 'contained':
      return (
        <span
          className={`inline-flex items-center gap-1.5 rounded-[4px] border border-indigo-200 bg-indigo-50 font-medium text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300 ${baseSize}`}
        >
          <Lock className={`${iconSize} shrink-0`} />
          <span className="capitalize">Contained</span>
        </span>
      );
    case 'resolved':
      return (
        <span
          className={`inline-flex items-center gap-1.5 rounded-[4px] border border-emerald-200 bg-emerald-50 font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 ${baseSize}`}
        >
          <CheckCheck className={`${iconSize} shrink-0`} />
          <span className="capitalize">Resolved</span>
        </span>
      );
    case 'closed':
    default:
      return (
        <span
          className={`inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] font-medium text-[var(--edusec-text-secondary)] ${baseSize}`}
        >
          <Archive className={`${iconSize} text-zinc-500 shrink-0`} />
          <span className="capitalize">Closed</span>
        </span>
      );
  }
};
