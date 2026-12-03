/**
 * Centralized typed API client for EduSec backend over same-origin /api/v1.
 */

import type {
  Alert,
  AuthLogoutResult,
  AuthSession,
  DetectionRunSummary,
  HealthResponse,
  SecurityEvent,
} from '../types';
import {
  buildRequestHeaders,
  notifyUnauthorized,
  resolveApiUrl,
  setCsrfToken,
} from './config';
import { incidentsApi } from './incidentsApi';

export class ApiError extends Error {
  public status: number;
  public details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function parseErrorDetail(res: Response, fallbackMessage: string): Promise<{ message: string; details: unknown }> {
  try {
    const errJson = await res.json();
    if (errJson && typeof errJson === 'object') {
      if ('detail' in errJson) {
        const msg =
          typeof errJson.detail === 'string' ? errJson.detail : JSON.stringify(errJson.detail);
        return { message: msg, details: errJson };
      }
      if ('message' in errJson && typeof errJson.message === 'string') {
        return { message: errJson.message, details: errJson };
      }
    }
    return { message: fallbackMessage, details: errJson };
  } catch {
    try {
      const text = await res.text();
      return { message: text.trim() || fallbackMessage, details: text };
    } catch {
      return { message: fallbackMessage, details: null };
    }
  }
}

export async function fetchJsonWithHeaders<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<{ data: T; headers: Headers }> {
  const url = resolveApiUrl(endpoint);
  const method = (options.method || 'GET').toUpperCase();
  const headers = buildRequestHeaders(method, url, options.headers);

  try {
    const res = await fetch(url, {
      ...options,
      method,
      credentials: 'include',
      headers,
    });

    if (!res.ok) {
      if (res.status === 401 && url !== '/api/v1/auth/login') {
        notifyUnauthorized();
      }
      const { message, details } = await parseErrorDetail(
        res,
        `API request to ${url} failed with HTTP ${res.status}`
      );
      throw new ApiError(message, res.status, details);
    }

    const data = (await res.json()) as T;
    return { data, headers: res.headers };
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    throw new ApiError(
      'Unable to reach the EduSec backend service. Verify the server is running and try again.',
      0,
      error
    );
  }
}

export const apiClient = {
  /**
   * Health Check
   */
  async getHealth(): Promise<HealthResponse> {
    const { data } = await fetchJsonWithHeaders<HealthResponse>('/api/v1/health');
    return data;
  },

  /**
   * Restore active session metadata & in-memory CSRF token
   */
  async getAuthMe(): Promise<AuthSession> {
    const { data } = await fetchJsonWithHeaders<AuthSession>('/api/v1/auth/me');
    setCsrfToken(data.csrf_token || null);
    return data;
  },

  /**
   * Authenticate single administrator via username and password
   */
  async login(username: string, password: string): Promise<AuthSession> {
    const { data } = await fetchJsonWithHeaders<AuthSession>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setCsrfToken(data.csrf_token || null);
    return data;
  },

  /**
   * Revoke current database session and clear cookie server-side
   */
  async logout(): Promise<AuthLogoutResult> {
    try {
      const { data } = await fetchJsonWithHeaders<AuthLogoutResult>('/api/v1/auth/logout', {
        method: 'POST',
      });
      return data;
    } finally {
      setCsrfToken(null);
    }
  },

  /**
   * Get paginated security events
   */
  async getEvents(params: { limit?: number; offset?: number } = {}): Promise<{
    events: SecurityEvent[];
    total: number;
  }> {
    const q = new URLSearchParams();
    if (params.limit !== undefined) q.set('limit', String(params.limit));
    if (params.offset !== undefined) q.set('offset', String(params.offset));

    const queryStr = q.toString() ? `?${q.toString()}` : '';
    const { data, headers } = await fetchJsonWithHeaders<SecurityEvent[]>(`/api/v1/events${queryStr}`);

    const totalHeader = headers.get('x-total-count') || headers.get('X-Total-Count');
    const total = totalHeader ? parseInt(totalHeader, 10) : data.length;

    return { events: data, total };
  },

  /**
   * Get paginated alerts with optional filters
   */
  async getAlerts(params: {
    severity?: string;
    status?: string;
    rule_id?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<{
    alerts: Alert[];
    total: number;
  }> {
    const q = new URLSearchParams();
    if (params.severity) q.set('severity', params.severity);
    if (params.status) q.set('status', params.status);
    if (params.rule_id) q.set('rule_id', params.rule_id);
    if (params.limit !== undefined) q.set('limit', String(params.limit));
    if (params.offset !== undefined) q.set('offset', String(params.offset));

    const queryStr = q.toString() ? `?${q.toString()}` : '';
    const { data, headers } = await fetchJsonWithHeaders<Alert[]>(`/api/v1/alerts${queryStr}`);

    const totalHeader = headers.get('x-total-count') || headers.get('X-Total-Count');
    const total = totalHeader ? parseInt(totalHeader, 10) : data.length;

    return { alerts: data, total };
  },

  /**
   * Get single alert details with evidence
   */
  async getAlertById(alertId: string): Promise<Alert> {
    const { data } = await fetchJsonWithHeaders<Alert>(`/api/v1/alerts/${encodeURIComponent(alertId)}`);
    return data;
  },

  /**
   * Get single security event details by ID
   */
  async getEventById(eventId: string): Promise<SecurityEvent> {
    const { data } = await fetchJsonWithHeaders<SecurityEvent>(`/api/v1/events/${encodeURIComponent(eventId)}`);
    return data;
  },

  /**
   * Run detection cycle over stored events
   */
  async runDetections(lookbackMinutes?: number): Promise<DetectionRunSummary> {
    const q = lookbackMinutes ? `?lookback_minutes=${lookbackMinutes}` : '';
    const { data } = await fetchJsonWithHeaders<DetectionRunSummary>(`/api/v1/detections/run${q}`, {
      method: 'POST',
    });
    return data;
  },

  /**
   * Ingest a synthetic security event
   */
  async ingestEvent(event: Record<string, unknown>): Promise<SecurityEvent> {
    const { data } = await fetchJsonWithHeaders<SecurityEvent>('/api/v1/events', {
      method: 'POST',
      body: JSON.stringify(event),
    });
    return data;
  },

  /**
   * Incidents API
   */
  incidents: incidentsApi,
};
