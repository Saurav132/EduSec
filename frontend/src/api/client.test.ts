// @ts-ignore
import { describe, it, beforeEach, afterEach } from 'node:test';
// @ts-ignore
import assert from 'node:assert/strict';
import { apiClient, ApiError, fetchJsonWithHeaders } from './client.ts';
import {
  API_BASE_URL,
  getCsrfToken,
  setCsrfToken,
  subscribeUnauthorized,
} from './config.ts';

describe('EduSec Frontend Same-Origin API Client & CSRF Protection', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setCsrfToken(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setCsrfToken(null);
  });

  it('uses /api/v1 same-origin base and never calls Render cross-origin directly', async () => {
    assert.strictEqual(API_BASE_URL, '/api/v1');

    const capturedUrls: string[] = [];
    const capturedInits: RequestInit[] = [];

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      capturedUrls.push(String(input));
      capturedInits.push(init || {});
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Total-Count': '0' },
      });
    }) as typeof fetch;

    await apiClient.getEvents({ limit: 10, offset: 0 });
    await apiClient.getAlerts({ limit: 10 });
    await apiClient.incidents.getIncidents({ limit: 10 });

    assert.strictEqual(capturedUrls.length, 3);
    for (let i = 0; i < capturedUrls.length; i++) {
      assert.ok(capturedUrls[i].startsWith('/api/v1/'), `Expected same-origin /api/v1 URL, got ${capturedUrls[i]}`);
      assert.ok(!capturedUrls[i].includes('onrender.com'));
      assert.strictEqual(capturedInits[i].credentials, 'include');
      const headers = new Headers(capturedInits[i].headers);
      assert.strictEqual(headers.get('X-EduSec-CSRF'), null);
      assert.strictEqual(headers.get('Authorization'), null);
      assert.strictEqual(headers.get('X-EduSec-Admin-Key'), null);
      assert.strictEqual(headers.get('X-EduSec-API-Key'), null);
    }
  });

  it('does not attach X-EduSec-CSRF on login, GET, or HEAD requests', async () => {
    setCsrfToken('existing-csrf-token');
    const seenCsrf: Array<{ url: string; method: string; csrf: string | null }> = [];

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seenCsrf.push({
        url: String(input),
        method: (init?.method || 'GET').toUpperCase(),
        csrf: headers.get('X-EduSec-CSRF'),
      });
      return new Response(
        JSON.stringify({
          authenticated: true,
          username: 'admin',
          role: 'admin',
          csrf_token: 'fresh-login-csrf',
          expires_at: '2026-12-03T00:00:00Z',
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    await apiClient.login('admin', 'secret');
    await apiClient.getAuthMe();
    await fetchJsonWithHeaders('/api/v1/health', { method: 'HEAD' });

    assert.strictEqual(seenCsrf[0].url, '/api/v1/auth/login');
    assert.strictEqual(seenCsrf[0].csrf, null);
    assert.strictEqual(seenCsrf[1].method, 'GET');
    assert.strictEqual(seenCsrf[1].csrf, null);
    assert.strictEqual(seenCsrf[2].method, 'HEAD');
    assert.strictEqual(seenCsrf[2].csrf, null);
    assert.strictEqual(getCsrfToken(), 'fresh-login-csrf');
  });

  it('attaches X-EduSec-CSRF to all authenticated state-changing methods (POST, PUT, PATCH, DELETE)', async () => {
    setCsrfToken('active-session-csrf');
    const captured: Array<{ url: string; method: string; csrf: string | null; auth: string | null }> = [];

    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      captured.push({
        url: String(input),
        method: (init?.method || 'GET').toUpperCase(),
        csrf: headers.get('X-EduSec-CSRF'),
        auth: headers.get('Authorization'),
      });
      return new Response(
        JSON.stringify({
          id: 'inc-1',
          notes: [],
          timeline: [],
          alert_ids: [],
          events_evaluated: 0,
          alerts_created: 0,
          alerts_existing: 0,
          new_alerts: [],
          authenticated: false,
          message: 'ok',
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    await apiClient.runDetections();
    await apiClient.incidents.updateIncidentStatus('inc-1', { status: 'investigating' });
    await fetchJsonWithHeaders('/api/v1/incidents/inc-1', { method: 'PUT', body: '{}' });
    await fetchJsonWithHeaders('/api/v1/incidents/inc-1', { method: 'DELETE' });
    await apiClient.logout();

    assert.strictEqual(captured.length, 5);
    assert.deepStrictEqual(
      captured.map((c) => c.method),
      ['POST', 'PATCH', 'PUT', 'DELETE', 'POST']
    );
    for (const item of captured) {
      assert.strictEqual(item.csrf, 'active-session-csrf', `Expected CSRF on ${item.method} ${item.url}`);
      assert.strictEqual(item.auth, null);
    }
    assert.strictEqual(getCsrfToken(), null, 'Logout must clear in-memory CSRF token');
  });

  it('notifies unauthorized subscribers and clears CSRF token on 401 from protected endpoint', async () => {
    setCsrfToken('will-be-cleared');
    let unauthorizedCount = 0;
    const unsubscribe = subscribeUnauthorized(() => {
      unauthorizedCount += 1;
    });

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ detail: 'Session expired' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    try {
      await assert.rejects(
        () => apiClient.getEvents(),
        (err: unknown) => err instanceof ApiError && err.status === 401
      );
      assert.strictEqual(unauthorizedCount, 1);
      assert.strictEqual(getCsrfToken(), null);
    } finally {
      unsubscribe();
    }
  });
});
