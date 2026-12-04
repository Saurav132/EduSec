import React from 'react';
import { ShieldAlert, AlertTriangle, AlertCircle, Info } from 'lucide-react';
import type { AlertSeverity } from '../../types';

interface SeverityBadgeProps {
  severity: AlertSeverity | string;
  size?: 'sm' | 'md';
}

export const SeverityBadge: React.FC<SeverityBadgeProps> = ({ severity, size = 'sm' }) => {
  const norm = String(severity).toLowerCase();

  switch (norm) {
    case 'critical':
      return (
        <span
          className={`inline-flex items-center gap-1.5 font-medium uppercase tracking-wider rounded-[4px] border border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 ${
            size === 'sm' ? 'px-2 py-0.5 text-[13px]' : 'px-2.5 py-1 text-[13px]'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span>Critical</span>
        </span>
      );
    case 'high':
      return (
        <span
          className={`inline-flex items-center gap-1.5 font-medium uppercase tracking-wider rounded-[4px] border border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-300 ${
            size === 'sm' ? 'px-2 py-0.5 text-[13px]' : 'px-2.5 py-1 text-[13px]'
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>High</span>
        </span>
      );
    case 'medium':
      return (
        <span
          className={`inline-flex items-center gap-1.5 font-medium uppercase tracking-wider rounded-[4px] border border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300 ${
            size === 'sm' ? 'px-2 py-0.5 text-[13px]' : 'px-2.5 py-1 text-[13px]'
          }`}
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Medium</span>
        </span>
      );
    case 'low':
    default:
      return (
        <span
          className={`inline-flex items-center gap-1.5 font-medium uppercase tracking-wider rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] text-[var(--edusec-text-secondary)] ${
            size === 'sm' ? 'px-2 py-0.5 text-[13px]' : 'px-2.5 py-1 text-[13px]'
          }`}
        >
          <Info className="h-3.5 w-3.5 shrink-0" />
          <span>{norm.toUpperCase() || 'LOW'}</span>
        </span>
      );
  }
};
