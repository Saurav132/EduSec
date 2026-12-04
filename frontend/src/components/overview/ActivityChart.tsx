import React from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { Activity } from 'lucide-react';
import type { SecurityEvent } from '../../types';
import { formatIstTime, parseDate } from '../../utils/dateUtils';
import { useTheme } from '../../context/useTheme';

interface ActivityChartProps {
  events: SecurityEvent[];
  loading?: boolean;
}

interface ChartDataPoint {
  timeLabel: string;
  total: number;
  failures: number;
  successes: number;
  timestamp: number;
}

export const ActivityChart: React.FC<ActivityChartProps> = ({ events, loading = false }) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const gridStroke = isDark ? '#23252A' : '#ECEEF0';
  const tickColor = isDark ? '#969AA2' : '#737373';
  const axisStroke = isDark ? '#2C2E33' : '#E2E4E7';
  const totalStroke = isDark ? '#ECEDEF' : '#171717';

  if (loading) {
    return (
      <div className="flex h-60 items-center justify-center rounded-[6px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] p-6">
        <div className="flex flex-col items-center gap-2">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--edusec-text-primary)] border-t-transparent" />
          <span className="text-[14px] text-[var(--edusec-text-secondary)]">Loading event telemetry...</span>
        </div>
      </div>
    );
  }

  if (!events || events.length === 0) {
    return (
      <div className="flex h-60 flex-col items-center justify-center rounded-[6px] border border-dashed border-[var(--edusec-border)] bg-[var(--edusec-bg-secondary)] p-6 text-center">
        <Activity className="mb-2 h-6 w-6 text-[var(--edusec-text-secondary)]" />
        <p className="text-[15px] font-medium text-[var(--edusec-text-primary)]">No Security Events Recorded</p>
        <p className="mt-1 max-w-sm text-[14px] text-[var(--edusec-text-secondary)]">
          No security events have been ingested yet. Ingest events via the collector to populate activity telemetry.
        </p>
      </div>
    );
  }

  const bucketMap = new Map<string, ChartDataPoint>();
  const sortedEvents = [...events].sort((a, b) => {
    const tA = parseDate(a.timestamp || a.created_at)?.getTime() || 0;
    const tB = parseDate(b.timestamp || b.created_at)?.getTime() || 0;
    return tA - tB;
  });

  sortedEvents.forEach((ev) => {
    const date = parseDate(ev.timestamp || ev.created_at);
    if (!date) return;
    const key = formatIstTime(date, { includeSeconds: true, includeSuffix: false });

    const existing = bucketMap.get(key) || {
      timeLabel: key,
      total: 0,
      failures: 0,
      successes: 0,
      timestamp: date.getTime(),
    };

    existing.total += 1;
    if (ev.outcome === 'failure') {
      existing.failures += 1;
    } else if (ev.outcome === 'success') {
      existing.successes += 1;
    }

    bucketMap.set(key, existing);
  });

  const chartData = Array.from(bucketMap.values());

  return (
    <div className="flex flex-col">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[18px] font-medium text-[var(--edusec-text-primary)] leading-[1.35]">
            Event Activity
          </h2>
          <p className="text-[14px] text-[var(--edusec-text-secondary)]">
            Chronological buckets from {events.length} sample events (IST)
          </p>
        </div>

        <div className="flex items-center gap-4 text-[13px]">
          <div className="flex items-center gap-1.5 text-[var(--edusec-text-secondary)]">
            <span className="h-2 w-2 rounded-full bg-[var(--edusec-text-primary)]" />
            <span>Total</span>
          </div>
          <div className="flex items-center gap-1.5 text-[var(--edusec-text-secondary)]">
            <span className="h-2 w-2 rounded-full bg-[#DC2626]" />
            <span>Failures</span>
          </div>
          <div className="flex items-center gap-1.5 text-[var(--edusec-text-secondary)]">
            <span className="h-2 w-2 rounded-full bg-[#16A34A]" />
            <span>Successes</span>
          </div>
        </div>
      </div>

      <div className="h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="2 2" stroke={gridStroke} vertical={false} />
            <XAxis
              dataKey="timeLabel"
              stroke={axisStroke}
              tick={{ fill: tickColor, fontSize: 12 }}
              tickLine={false}
            />
            <YAxis
              stroke={axisStroke}
              tick={{ fill: tickColor, fontSize: 12 }}
              tickLine={false}
              allowDecimals={false}
            />
            <Tooltip
              content={({ active, payload, label }) => {
                if (active && payload && payload.length) {
                  return (
                    <div className="rounded-[4px] border border-[var(--edusec-border)] bg-[var(--edusec-bg-main)] px-3 py-2 text-[13px]">
                      <p className="mb-1.5 font-mono text-[13px] font-medium text-[var(--edusec-text-secondary)]">
                        IST: {label}
                      </p>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-4 text-[var(--edusec-text-primary)]">
                          <span>Total</span>
                          <span className="font-medium tabular-nums">{payload[0]?.value}</span>
                        </div>
                        <div className="flex items-center justify-between gap-4 text-[#DC2626]">
                          <span>Failures</span>
                          <span className="font-medium tabular-nums">{payload[1]?.value || 0}</span>
                        </div>
                        <div className="flex items-center justify-between gap-4 text-[#16A34A]">
                          <span>Successes</span>
                          <span className="font-medium tabular-nums">{payload[2]?.value || 0}</span>
                        </div>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />
            <Line
              type="monotone"
              dataKey="total"
              stroke={totalStroke}
              strokeWidth={1.75}
              dot={false}
              activeDot={{ r: 3 }}
            />
            <Line
              type="monotone"
              dataKey="failures"
              stroke="#DC2626"
              strokeWidth={1.5}
              dot={false}
              activeDot={{ r: 3 }}
            />
            <Line
              type="monotone"
              dataKey="successes"
              stroke="#16A34A"
              strokeWidth={1.5}
              dot={false}
              activeDot={{ r: 3 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
