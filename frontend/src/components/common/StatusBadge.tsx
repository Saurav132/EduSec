import React from 'react';
import { CircleDot, Eye, CheckCheck, Archive } from 'lucide-react';
import type { AlertStatus } from '../../types';

interface StatusBadgeProps {
  status: AlertStatus | string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status }) => {
  const norm = String(status).toLowerCase();

  switch (norm) {
    case 'open':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[13px] font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
          <CircleDot className="h-3.5 w-3.5" />
          <span>Open</span>
        </span>
      );
    case 'acknowledged':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[13px] font-medium text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300">
          <Eye className="h-3.5 w-3.5" />
          <span>Investigating</span>
        </span>
      );
    case 'resolved':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[13px] font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckCheck className="h-3.5 w-3.5" />
          <span>Resolved</span>
        </span>
      );
    case 'closed':
    default:
      return (
        <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--edusec-text-secondary)]">
          <Archive className="h-3.5 w-3.5" />
          <span>Closed</span>
        </span>
      );
  }
};
