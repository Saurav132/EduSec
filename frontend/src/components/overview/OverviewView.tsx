import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import type { Alert, HealthResponse, NavigationTab, SecurityEvent } from '../../types';
import { SeverityBadge } from '../common/SeverityBadge';
import { OutcomeBadge } from '../common/OutcomeBadge';
import { StatusBadge } from '../common/StatusBadge';
import { ActivityChart } from './ActivityChart';
import { SeverityDistributionChart } from './SeverityDistributionChart';
import { formatIstClock, formatIstDateTime, formatIstTime } from '../../utils/dateUtils';

interface OverviewViewProps {
  totalEvents: number | null;
  totalAlerts: number | null;
  openAlerts: number | null;
  criticalAlerts: number | null;
  highAlerts: number | null;
  recentEvents: SecurityEvent[];
  recentAlerts: Alert[];
  health: HealthResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onNavigateTab: (tab: NavigationTab) => void;
  onSelectEvent?: (event: SecurityEvent) => void;
  onSelectAlert?: (alert: Alert) => void;
  onRunDetection: () => Promise<void>;
  runningDetection: boolean;
  autoRefreshEnabled?: boolean;
  onToggleAutoRefresh?: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  totalEvents,
  totalAlerts,
  openAlerts,
  criticalAlerts,
  highAlerts,
  recentEvents,
  recentAlerts,
  health,
  loading,
  error,
  onRefresh,
  onNavigateTab,
  onSelectEvent,
  onSelectAlert,
  onRunDetection,
  runningDetection,
  autoRefreshEnabled = true,
  onToggleAutoRefresh,
}) => {
  const [istTime, setIstTime] = useState<string>(() => formatIstClock(new Date()));

  useEffect(() => {
    const interval = setInterval(() => {
      setIstTime(formatIstClock(new Date()));
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const isHealthy = health?.status === 'healthy' && health?.database?.ready === true;

  const metrics: {
    label: string;
    value: number | null;
    subtext: string;
    targetTab: NavigationTab;
    dotColor?: string;
  }[] = [
    {
      label: 'Stored Events',
      value: totalEvents,
      subtext: 'Total records ingested',
      targetTab: 'events',
    },
    {
      label: 'Total Alerts',
      value: totalAlerts,
      subtext: 'Rule matches recorded',
      targetTab: 'alerts',
    },
    {
      label: 'Open Alerts',
      value: openAlerts,
      subtext: 'Awaiting review',
      targetTab: 'alerts',
      dotColor: (openAlerts ?? 0) > 0 ? 'bg-amber-500' : undefined,
    },
    {
      label: 'High Severity',
      value: highAlerts,
      subtext: 'Priority detections',
      targetTab: 'alerts',
      dotColor: (highAlerts ?? 0) > 0 ? 'bg-orange-500' : undefined,
    },
    {
      label: 'Critical Severity',
      value: criticalAlerts,
      subtext: 'Immediate attention',
      targetTab: 'alerts',
      dotColor: (criticalAlerts ?? 0) > 0 ? 'bg-red-600' : undefined,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Compact Page Heading (26px) & Minimal Operational Status Bar */}
      <div className="flex flex-col gap-3 border-b border-[var(--edusec-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[26px] font-medium tracking-tight text-[var(--edusec-text-primary)] leading-[1.25]">
            Overview
          </h1>
          <p className="mt-1 text-[14px] text-[var(--edusec-text-secondary)]">
            Live security telemetry, detection metrics, and recent system activity
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="inline-flex h-9 items-center gap-2 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-3 text-[13px] text-[var(--edusec-text-secondary)]"
            title={health?.database?.details || 'Operational telemetry status'}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isHealthy ? 'bg-emerald-600' : 'bg-red-600'
              }`}
              aria-hidden="true"
            />
            <span className="font-medium text-[var(--edusec-text-primary)]">
              {isHealthy ? 'Operational' : 'Degraded'}
            </span>
            <span className="text-[var(--edusec-border)]">|</span>
            <span className="font-mono text-[13px]">{istTime}</span>
          </div>

          {onToggleAutoRefresh && (
            <button
              type="button"
              onClick={onToggleAutoRefresh}
              role="switch"
              aria-checked={autoRefreshEnabled}
              aria-label={`Toggle automatic dashboard refresh (currently ${autoRefreshEnabled ? 'enabled' : 'disabled'})`}
              className="inline-flex h-9 items-center gap-2 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors cursor-pointer"
              title={`Toggle 5s auto-refresh (${autoRefreshEnabled ? 'On' : 'Paused'})`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  autoRefreshEnabled ? 'bg-emerald-600' : 'bg-[var(--edusec-text-secondary)] opacity-50'
                }`}
              />
              <span>{autoRefreshEnabled ? 'Auto 5s' : 'Auto Off'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors disabled:opacity-50 cursor-pointer"
            title="Refresh overview metrics"
          >
            <RefreshCw className={`h-4 w-4 text-[var(--edusec-text-secondary)] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={onRunDetection}
            disabled={runningDetection || !isHealthy}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[var(--edusec-accent)] px-3.5 text-[14px] font-medium text-[var(--edusec-accent-text)] hover:bg-[var(--edusec-accent-hover)] transition-colors disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            title="Execute detection engine over stored security events"
          >
            <Zap className="h-4 w-4" />
            <span>{runningDetection ? 'Running...' : 'Run Detection'}</span>
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="flex items-center justify-between rounded-[6px] border border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30 px-4 py-3 text-[14px] text-red-900 dark:text-red-200">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
            <div>
              <span className="font-medium">Backend communication issue: </span>
              <span className="text-red-700 dark:text-red-300">{error}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-red-300 dark:border-red-800 bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-red-800 dark:text-red-200 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Flat Horizontal Metrics Strip with Vertical Dividers */}
      <section aria-label="Key telemetry metrics" className="border-b border-[var(--edusec-border)] pb-6">
        <div className="grid grid-cols-2 rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--edusec-border)]">
          {metrics.map((metric) => (
            <button
              key={metric.label}
              type="button"
              onClick={() => onNavigateTab(metric.targetTab)}
              className="group flex flex-col justify-between px-4 py-3.5 text-left transition-colors hover:bg-[var(--edusec-bg-secondary)] focus:outline-hidden cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[14px] font-medium text-[var(--edusec-text-secondary)]">
                  {metric.label}
                </span>
                {metric.dotColor && (
                  <span className={`h-2 w-2 rounded-full ${metric.dotColor}`} aria-hidden="true" />
                )}
              </div>
              <div className="mt-2">
                {loading ? (
                  <div className="h-7 w-14 animate-pulse rounded-[4px] bg-[var(--edusec-bg-secondary)]" />
                ) : (
                  <span className="text-[24px] font-medium tracking-tight text-[var(--edusec-text-primary)] tabular-nums">
                    {metric.value !== null ? metric.value : '—'}
                  </span>
                )}
              </div>
              <span className="mt-1 text-[13px] text-[var(--edusec-text-secondary)]">
                {metric.subtext}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Event Activity & Alert Severity Section */}
      <section className="grid grid-cols-1 gap-6 border-b border-[var(--edusec-border)] pb-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <ActivityChart events={recentEvents} loading={loading} />
        </div>
        <div className="lg:col-span-4 lg:border-l lg:border-[var(--edusec-border)] lg:pl-6">
          <SeverityDistributionChart
            alerts={recentAlerts}
            totalAlerts={totalAlerts ?? 0}
            loading={loading}
          />
        </div>
      </section>

      {/* Full-Width Recent Security Events Table */}
      <section className="border-b border-[var(--edusec-border)] pb-6">
        <div className="mb-3.5 flex items-center justify-between">
          <div>
            <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)] leading-[1.35]">
              Recent Security Events
            </h2>
            <p className="text-[14px] text-[var(--edusec-text-secondary)]">
              Latest ingested telemetry records
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('events')}
            className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)] transition-colors cursor-pointer"
          >
            <span>View all ({totalEvents ?? 0})</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {loading ? (
          <div className="space-y-2 py-2">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-11 w-full animate-pulse rounded-[4px] bg-[var(--edusec-bg-secondary)]" />
            ))}
          </div>
        ) : recentEvents.length === 0 ? (
          <div className="flex h-36 flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-4 text-center">
            <Activity className="mb-2 h-5 w-5 text-[var(--edusec-text-secondary)]" />
            <p className="text-[15px] font-medium text-[var(--edusec-text-primary)]">No Events Stored</p>
            <p className="mt-1 text-[14px] text-[var(--edusec-text-secondary)]">
              No ingested telemetry records are stored yet.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
            <table className="w-full text-left text-[14px]">
              <thead>
                <tr className="border-b border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] text-[13px] text-[var(--edusec-text-secondary)]">
                  <th className="px-4 py-3 font-medium">Time (IST)</th>
                  <th className="px-4 py-3 font-medium">Outcome</th>
                  <th className="px-4 py-3 font-medium">Event Type</th>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Source IP</th>
                  <th className="px-4 py-3 font-medium">Host / Asset</th>
                  <th className="px-4 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--edusec-border)]">
                {recentEvents.slice(0, 8).map((event) => (
                  <tr
                    key={event.id}
                    className="transition-colors hover:bg-[var(--edusec-bg-secondary)]"
                  >
                    <td
                      className="whitespace-nowrap px-4 py-3 font-mono text-[13px] text-[var(--edusec-text-secondary)]"
                      title={formatIstDateTime(event.timestamp || event.created_at)}
                    >
                      {formatIstTime(event.timestamp || event.created_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <OutcomeBadge outcome={event.outcome} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[13px] font-medium text-[var(--edusec-text-primary)]">
                      {event.event_type}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[14px] text-[var(--edusec-text-primary)]">
                      {event.username || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[13px] text-[var(--edusec-text-secondary)]">
                      {event.source_ip || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[13px] text-[var(--edusec-text-secondary)]">
                      {event.asset_id || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {onSelectEvent && (
                        <button
                          type="button"
                          onClick={() => onSelectEvent(event)}
                          className="inline-flex h-8 items-center rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors cursor-pointer"
                        >
                          Inspect
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Full-Width Recent Security Alerts Table */}
      <section>
        <div className="mb-3.5 flex items-center justify-between">
          <div>
            <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)] leading-[1.35]">
              Recent Security Alerts
            </h2>
            <p className="text-[14px] text-[var(--edusec-text-secondary)]">
              Latest rule-based detections requiring review
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('alerts')}
            className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--edusec-text-secondary)] hover:text-[var(--edusec-text-primary)] transition-colors cursor-pointer"
          >
            <span>View all ({totalAlerts ?? 0})</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {loading ? (
          <div className="space-y-2 py-2">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-11 w-full animate-pulse rounded-[4px] bg-[var(--edusec-bg-secondary)]" />
            ))}
          </div>
        ) : recentAlerts.length === 0 ? (
          <div className="flex h-36 flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] px-4 text-center">
            <ShieldAlert className="mb-2 h-5 w-5 text-[var(--edusec-text-secondary)]" />
            <p className="text-[15px] font-medium text-[var(--edusec-text-primary)]">
              No Security Alerts Detected
            </p>
            <p className="mt-1 text-[14px] text-[var(--edusec-text-secondary)]">
              Run the detection engine over stored events to evaluate detection rules.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)]">
            <table className="w-full text-left text-[14px]">
              <thead>
                <tr className="border-b border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] text-[13px] text-[var(--edusec-text-secondary)]">
                  <th className="px-4 py-3 font-medium">Time (IST)</th>
                  <th className="px-4 py-3 font-medium">Severity</th>
                  <th className="px-4 py-3 font-medium">Rule ID</th>
                  <th className="px-4 py-3 font-medium">Title</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--edusec-border)]">
                {recentAlerts.slice(0, 5).map((alert) => (
                  <tr
                    key={alert.id}
                    className="transition-colors hover:bg-[var(--edusec-bg-secondary)]"
                  >
                    <td
                      className="whitespace-nowrap px-4 py-3 font-mono text-[13px] text-[var(--edusec-text-secondary)]"
                      title={formatIstDateTime(alert.created_at)}
                    >
                      {formatIstTime(alert.created_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <SeverityBadge severity={alert.severity} size="sm" />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[13px] text-[var(--edusec-text-secondary)]">
                      {alert.rule_id}
                    </td>
                    <td className="px-4 py-3 text-[14px] font-medium text-[var(--edusec-text-primary)]">
                      <span className="line-clamp-1">{alert.title}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <StatusBadge status={alert.status} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {onSelectAlert && (
                        <button
                          type="button"
                          onClick={() => onSelectAlert(alert)}
                          className="inline-flex h-8 items-center rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 text-[14px] font-medium text-[var(--edusec-text-primary)] hover:bg-[var(--edusec-bg-secondary)] transition-colors cursor-pointer"
                        >
                          Inspect
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
