import React from 'react';
import { CheckCircle2, XCircle, HelpCircle } from 'lucide-react';
import type { EventOutcome } from '../../types';

interface OutcomeBadgeProps {
  outcome: EventOutcome | string;
}

export const OutcomeBadge: React.FC<OutcomeBadgeProps> = ({ outcome }) => {
  const norm = String(outcome).toLowerCase();

  if (norm === 'success') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[13px] font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>Success</span>
      </span>
    );
  }

  if (norm === 'failure' || norm === 'failed') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-red-200 bg-red-50 px-2.5 py-0.5 text-[13px] font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
        <XCircle className="h-3.5 w-3.5 shrink-0" />
        <span>Failure</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-2.5 py-0.5 text-[13px] font-medium text-[var(--edusec-text-secondary)]">
      <HelpCircle className="h-3.5 w-3.5 shrink-0" />
      <span>{norm || 'Unknown'}</span>
    </span>
  );
};
