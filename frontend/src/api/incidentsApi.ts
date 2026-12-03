/**
 * Typed API client for EduSec Incidents using same-origin session + CSRF transport.
 */

import type {
  AddIncidentNoteInput,
  CreateIncidentInput,
  Incident,
  IncidentFilterParams,
  IncidentNote,
  IncidentsListResponse,
  UpdateIncidentStatusInput,
} from '../types';
import { ApiError, fetchJsonWithHeaders } from './client';

function normalizeIncident(inc: Incident): Incident {
  return {
    ...inc,
    notes: inc.notes || [],
    timeline: inc.timeline || [],
    alert_ids: inc.alert_ids || [],
    is_fixture: false,
  };
}

export const incidentsApi = {
  /**
   * Retained for interface compatibility; live backend integration has no fixtures.
   */
  resetFixtures(): void {
    // No-op in live authenticated backend mode
  },

  /**
   * Fetch paginated incidents with optional filters
   */
  async getIncidents(params: IncidentFilterParams = {}): Promise<IncidentsListResponse> {
    const q = new URLSearchParams();
    if (params.status && params.status !== 'all') q.set('status', params.status);
    if (params.severity && params.severity !== 'all') q.set('severity', params.severity);
    if (params.search) q.set('search', params.search);
    if (params.limit !== undefined) q.set('limit', String(params.limit));
    if (params.offset !== undefined) q.set('offset', String(params.offset));

    const queryStr = q.toString() ? `?${q.toString()}` : '';
    const { data, headers } = await fetchJsonWithHeaders<Incident[]>(`/api/v1/incidents${queryStr}`);

    const totalHeader = headers.get('x-total-count') || headers.get('X-Total-Count');
    const total = totalHeader ? parseInt(totalHeader, 10) : data.length;

    return {
      incidents: data.map(normalizeIncident),
      total,
      source: 'live_backend',
    };
  },

  /**
   * Get single incident details
   */
  async getIncidentById(id: string): Promise<Incident> {
    try {
      const { data } = await fetchJsonWithHeaders<Incident>(
        `/api/v1/incidents/${encodeURIComponent(id)}`
      );
      return normalizeIncident(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        throw new ApiError(`Incident "${id}" not found.`, 404, err.details);
      }
      throw err;
    }
  },

  /**
   * Create a new incident (requires authenticated admin session + CSRF)
   */
  async createIncident(input: CreateIncidentInput): Promise<Incident> {
    const { data } = await fetchJsonWithHeaders<Incident>('/api/v1/incidents', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return normalizeIncident(data);
  },

  /**
   * Update incident status (requires authenticated admin session + CSRF)
   */
  async updateIncidentStatus(
    id: string,
    input: UpdateIncidentStatusInput
  ): Promise<Incident> {
    const { data } = await fetchJsonWithHeaders<Incident>(
      `/api/v1/incidents/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
    return normalizeIncident(data);
  },

  /**
   * Add an investigation note (requires authenticated admin session + CSRF)
   */
  async addIncidentNote(
    id: string,
    input: AddIncidentNoteInput
  ): Promise<IncidentNote> {
    const { data } = await fetchJsonWithHeaders<IncidentNote>(
      `/api/v1/incidents/${encodeURIComponent(id)}/notes`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
    return data;
  },

  /**
   * Link additional alerts to an existing incident (requires authenticated admin session + CSRF)
   */
  async linkAlerts(id: string, alertIds: string[]): Promise<Incident> {
    const { data } = await fetchJsonWithHeaders<Incident>(
      `/api/v1/incidents/${encodeURIComponent(id)}/alerts`,
      {
        method: 'POST',
        body: JSON.stringify({ alert_ids: alertIds }),
      }
    );
    return normalizeIncident(data);
  },
};
