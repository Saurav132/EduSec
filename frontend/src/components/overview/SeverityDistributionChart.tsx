import React from 'react';
import { ShieldAlert } from 'lucide-react';
import type { Alert } from '../../types';

interface SeverityDistributionProps {
  alerts: Alert[];
  totalAlerts: number;
  loading?: boolean;
}

const SEVERITY_CONFIG: Record<string, { label: string; color: string }> = {
  critical: { label: 'Critical', color: '#DC2626' },
  high: { label: 'High', color: '#EA580C' },
  medium: { label: 'Medium', color: '#D97706' },
  low: { label: 'Low', color: '#737373' },
};

export const SeverityDistributionChart: React.FC<SeverityDistributionProps> = ({
  alerts,
  totalAlerts,
  loading = false,
}) => {
  if (loading) {
    return (
      <div className="flex h-60 items-center justify-center rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-6">
        <div className="flex flex-col items-center gap-2">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--edusec-text-primary)] border-t-transparent" />
          <span className="text-[14px] text-[var(--edusec-text-secondary)]">Loading severity breakdown...</span>
        </div>
      </div>
    );
  }

  const counts: Record<string, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };

  alerts.forEach((alert) => {
    const sev = alert.severity?.toLowerCase();
    if (sev && counts[sev] !== undefined) {
      counts[sev] += 1;
    }
  });

  const sampleCount = alerts.length;
  const hasData = sampleCount > 0;

  return (
    <div className="flex h-full flex-col justify-between">
      <div className="mb-3 flex items-baseline justify-between">
        <div>
          <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)] leading-[1.35]">
            Alert Severity
          </h2>
          <p className="text-[14px] text-[var(--edusec-text-secondary)]">
            From {sampleCount} alert records
          </p>
        </div>
        <span className="text-[13px] text-[var(--edusec-text-secondary)] tabular-nums">
          {totalAlerts} total
        </span>
      </div>

      {!hasData ? (
        <div className="flex h-48 flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-4 text-center">
          <ShieldAlert className="mb-2 h-5 w-5 text-[var(--edusec-text-secondary)]" />
          <p className="text-[15px] font-medium text-[var(--edusec-text-primary)]">No Security Alerts</p>
          <p className="mt-1 text-[14px] text-[var(--edusec-text-secondary)]">
            Zero alerts currently recorded.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--edusec-border)] rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
          {(['critical', 'high', 'medium', 'low'] as const).map((key) => {
            const count = counts[key];
            const cfg = SEVERITY_CONFIG[key];
            const percent = sampleCount > 0 ? Math.round((count / sampleCount) * 100) : 0;

            return (
              <div key={key} className="px-3.5 py-2.5">
                <div className="flex items-center justify-between text-[14px]">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: cfg.color }}
                      aria-hidden="true"
                    />
                    <span className="font-medium text-[var(--edusec-text-primary)]">{cfg.label}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[14px] tabular-nums">
                    <span className="font-medium text-[var(--edusec-text-primary)]">{count}</span>
                    <span className="text-[13px] text-[var(--edusec-text-secondary)]">({percent}%)</span>
                  </div>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-[2px] bg-[var(--edusec-bg-secondary)]">
                  <div
                    className="h-full"
                    style={{
                      width: `${percent}%`,
                      backgroundColor: cfg.color,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
