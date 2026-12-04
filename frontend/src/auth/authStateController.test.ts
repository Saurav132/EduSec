// @ts-ignore
import { describe, it, beforeEach } from 'node:test';
// @ts-ignore
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError } from '../api/client.ts';
import { getCsrfToken, notifyUnauthorized, setCsrfToken } from '../api/config.ts';
import { AuthStateController, type AuthApiAdapter } from './authStateController.ts';
import { LoginView } from '../components/auth/LoginView.tsx';
import { Header } from '../components/common/Header.tsx';
import { OverviewView } from '../components/overview/OverviewView.tsx';
import { EventsView } from '../components/events/EventsView.tsx';
import { AlertsView } from '../components/alerts/AlertsView.tsx';
import { IncidentsView } from '../components/incidents/IncidentsView.tsx';
import { AuthProvider } from '../context/AuthContext.tsx';
import { ThemeProvider } from '../context/ThemeContext.tsx';
import App from '../App.tsx';

describe('EduSec Frontend Authentication State Controller & UI Views', () => {
  beforeEach(() => {
    setCsrfToken(null);
  });

  it('deduplicates concurrent session restoration requests and restores authenticated state', async () => {
    let meCalls = 0;
    let resolveMe!: (val: {
      authenticated: boolean;
      username: string;
      role: 'admin';
      csrf_token: string;
      expires_at: string;
    }) => void;

    const api: AuthApiAdapter = {
      getAuthMe: () => {
        meCalls += 1;
        return new Promise((resolve) => {
          resolveMe = resolve;
        });
      },
      login: async () => {
        throw new Error('unused');
      },
      logout: async () => ({}),
    };

    const controller = new AuthStateController(api);
    assert.strictEqual(controller.getState().status, 'loading');

    const p1 = controller.restoreSession();
    const p2 = controller.restoreSession();
    assert.strictEqual(meCalls, 1, 'StrictMode/concurrent restores must share one GET /auth/me request');

    resolveMe({
      authenticated: true,
      username: 'soc_admin',
      role: 'admin',
      csrf_token: 'csrf-restored-123',
      expires_at: '2026-12-03T08:00:00Z',
    });

    const [s1, s2] = await Promise.all([p1, p2]);
    assert.strictEqual(s1.status, 'authenticated');
    assert.strictEqual(s2.username, 'soc_admin');
    assert.strictEqual(getCsrfToken(), 'csrf-restored-123');
    controller.dispose();
  });

  it('transitions to unauthenticated on 401 during session restoration', async () => {
    const api: AuthApiAdapter = {
      getAuthMe: async () => {
        throw new ApiError('Authentication required.', 401);
      },
      login: async () => {
        throw new Error('unused');
      },
      logout: async () => ({}),
    };

    const controller = new AuthStateController(api);
    const state = await controller.restoreSession();
    assert.strictEqual(state.status, 'unauthenticated');
    assert.strictEqual(state.username, null);
    assert.strictEqual(getCsrfToken(), null);
    controller.dispose();
  });

  it('transitions to recoverable error when backend is unavailable during restoration', async () => {
    const api: AuthApiAdapter = {
      getAuthMe: async () => {
        throw new ApiError('Network down', 0);
      },
      login: async () => {
        throw new Error('unused');
      },
      logout: async () => ({}),
    };

    const controller = new AuthStateController(api);
    const state = await controller.restoreSession();
    assert.strictEqual(state.status, 'error');
    assert.strictEqual(state.username, null);
    assert.ok(state.errorMessage?.includes('Network down'));
    controller.dispose();
  });

  it('handles login success, generic 401 failure, logout, and global 401 invalidation', async () => {
    let logoutCalled = 0;
    const api: AuthApiAdapter = {
      getAuthMe: async () => {
        throw new ApiError('Unauthorized', 401);
      },
      login: async (username, password) => {
        if (username === 'soc_admin' && password === 'good-pass') {
          return {
            authenticated: true,
            username: 'soc_admin',
            role: 'admin',
            csrf_token: 'csrf-from-login',
            expires_at: '2026-12-03T08:00:00Z',
          };
        }
        throw new ApiError('Invalid authentication credentials', 401);
      },
      logout: async () => {
        logoutCalled += 1;
        setCsrfToken(null);
        return { authenticated: false };
      },
    };

    const controller = new AuthStateController(api);
    await controller.restoreSession();
    assert.strictEqual(controller.getState().status, 'unauthenticated');

    // Invalid login returns generic error without distinguishing username/password
    await assert.rejects(
      () => controller.login('soc_admin', 'wrong'),
      (err: unknown) => err instanceof Error && err.message === 'Invalid username or password.'
    );
    assert.strictEqual(controller.getState().status, 'unauthenticated');

    // Valid login authenticates and populates in-memory CSRF token
    await controller.login('soc_admin', 'good-pass');
    assert.strictEqual(controller.getState().status, 'authenticated');
    assert.strictEqual(controller.getState().username, 'soc_admin');
    assert.strictEqual(getCsrfToken(), 'csrf-from-login');

    // Global 401 invalidation clears auth state & CSRF token
    notifyUnauthorized();
    assert.strictEqual(controller.getState().status, 'unauthenticated');
    assert.strictEqual(getCsrfToken(), null);

    // Re-login and explicit logout clears session
    await controller.login('soc_admin', 'good-pass');
    await controller.logout();
    assert.strictEqual(logoutCalled, 1);
    assert.strictEqual(controller.getState().status, 'unauthenticated');
    assert.strictEqual(getCsrfToken(), null);
    controller.dispose();
  });

  it('renders single-admin login form and authenticated top navbar without Demo/Read-Only UI', () => {
    const loginHtml = renderToStaticMarkup(
      React.createElement(LoginView, { onLogin: async () => {} })
    );
    assert.ok(loginHtml.includes('id="admin-username"'));
    assert.ok(loginHtml.includes('id="admin-password"'));
    assert.ok(loginHtml.includes('Sign In'));
    assert.ok(!loginHtml.includes('Demo'));
    assert.ok(!loginHtml.includes('Read-Only'));
    assert.ok(!loginHtml.includes('EDUSEC_AUTH_ADMIN_KEY'));
    assert.ok(!loginHtml.includes('Register'));

    const headerHtml = renderToStaticMarkup(
      React.createElement(Header, {
        currentTab: 'overview',
        onTabChange: () => {},
        health: null,
        backendOnline: true,
        alertsCount: 2,
        incidentsCount: 1,
        username: 'admin',
        onLogout: async () => {},
      })
    );
    assert.ok(headerHtml.includes('EduSec'));
    assert.ok(headerHtml.includes('Overview'));
    assert.ok(headerHtml.includes('Security Events'));
    assert.ok(headerHtml.includes('Alerts'));
    assert.ok(headerHtml.includes('Incidents'));
    assert.ok(headerHtml.includes('Connected'));
    assert.ok(headerHtml.includes('Switch to dark theme'));
    assert.ok(headerHtml.includes('admin'));
    assert.ok(headerHtml.includes('Sign Out'));
    assert.ok(!headerHtml.includes('Demo (Read-Only)'));
    assert.ok(!headerHtml.includes('Analyst Mode'));
    assert.ok(!headerHtml.includes('127.0.0.1:8080'));
    assert.ok(headerHtml.includes('aria-current="page"'));
    assert.ok(headerHtml.includes('aria-label="Open navigation menu"'));

    const overviewHtml = renderToStaticMarkup(
      React.createElement(OverviewView, {
        totalEvents: 12,
        totalAlerts: 3,
        openAlerts: 2,
        criticalAlerts: 1,
        highAlerts: 1,
        recentEvents: [
          {
            id: 'evt-overview-1',
            event_type: 'authentication',
            timestamp: '2026-12-04T05:30:00Z',
            source_ip: '203.0.113.10',
            username: 'admin',
            asset_id: 'host-1',
            outcome: 'success',
            metadata: {},
            created_at: '2026-12-04T05:30:00Z',
          },
        ],
        recentAlerts: [],
        health: {
          status: 'healthy',
          app_name: 'EduSec',
          api_version: '0.1.0',
          database: { ready: true, details: 'OK' },
        },
        loading: false,
        error: null,
        onRefresh: () => {},
        onNavigateTab: () => {},
        onSelectEvent: () => {},
        onSelectAlert: () => {},
        onRunDetection: async () => {},
        runningDetection: false,
      })
    );
    assert.ok(overviewHtml.includes('Overview'));
    assert.ok(overviewHtml.includes('Operational'));
    assert.ok(overviewHtml.includes('Stored Events'));
    assert.ok(overviewHtml.includes('Recent Security Events'));
    assert.ok(overviewHtml.includes('203.0.113.10'));
    assert.ok(overviewHtml.includes('Inspect'));
    assert.ok(!overviewHtml.includes('<linearGradient'));

    // Verify ThemeProvider + Events/Alerts/Incidents & full-screen Investigation Modal render cleanly
    const eventsModalHtml = renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(EventsView, {
          events: [
            {
              id: 'evt-modal-1',
              event_type: 'linux_auth',
              timestamp: '2026-12-04T05:30:00Z',
              source_ip: '127.0.0.1',
              username: 'saurav',
              asset_id: 'saurav',
              outcome: 'success',
              metadata: { action: 'session_opened', syslog_identifier: 'sudo', target_user: 'root' },
              created_at: '2026-12-04T05:30:00Z',
            },
          ],
          totalEvents: 1,
          loading: false,
          error: null,
          page: 0,
          pageSize: 50,
          onPageChange: () => {},
          onPageSizeChange: () => {},
          onRefresh: () => {},
          selectedEventId: 'evt-modal-1',
          onSelectEvent: () => {},
        })
      )
    );
    assert.ok(eventsModalHtml.includes('fixed inset-0 z-50'));
    assert.ok(eventsModalHtml.includes('Security Events'));

    const alertsHtml = renderToStaticMarkup(
      React.createElement(AlertsView, {
        alerts: [],
        totalAlerts: 0,
        loading: false,
        error: null,
        severityFilter: 'all',
        statusFilter: 'all',
        onSeverityFilterChange: () => {},
        onStatusFilterChange: () => {},
        page: 0,
        pageSize: 50,
        onPageChange: () => {},
        onRefresh: () => {},
        selectedAlertId: null,
        onSelectAlertId: () => {},
        onRunDetection: async () => {},
        runningDetection: false,
      })
    );
    assert.ok(alertsHtml.includes('Alerts'));

    const incidentsHtml = renderToStaticMarkup(
      React.createElement(IncidentsView, {
        incidents: [],
        totalIncidents: 0,
        loading: false,
        error: null,
        source: 'live_backend',
        statusFilter: 'all',
        severityFilter: 'all',
        onStatusFilterChange: () => {},
        onSeverityFilterChange: () => {},
        page: 0,
        pageSize: 50,
        onPageChange: () => {},
        onRefresh: () => {},
        selectedIncidentId: null,
        onSelectIncidentId: () => {},
        onIncidentCreated: () => {},
        onIncidentUpdated: () => {},
        createModalOpen: false,
        onCreateModalOpenChange: () => {},
      })
    );
    assert.ok(incidentsHtml.includes('Incidents'));
    assert.ok(incidentsHtml.includes('Create Incident'));

    // App gated under AuthProvider starts in loading state without rendering protected dashboard
    let fetchCalled = false;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetchCalled = true;
      return new Response('{}', { status: 500 });
    }) as typeof fetch;
    try {
      const appLoadingHtml = renderToStaticMarkup(
        React.createElement(AuthProvider, null, React.createElement(App))
      );
      assert.ok(appLoadingHtml.includes('Verifying administrator session...'));
      assert.ok(!appLoadingHtml.includes('Security Operations Center'));
      assert.strictEqual(fetchCalled, false, 'Protected endpoints must not be fetched prior to session restoration');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
