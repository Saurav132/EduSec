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
import { Sidebar } from '../components/common/Sidebar.tsx';
import { AuthProvider } from '../context/AuthContext.tsx';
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

  it('renders single-admin login form and authenticated Header/Sidebar without Demo/Read-Only UI', () => {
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
        onMobileMenuToggle: () => {},
        pageTitle: 'Security Operations Center',
        health: null,
        loading: false,
        onRefresh: () => {},
        onRunDetection: async () => {},
        runningDetection: false,
        username: 'soc_admin',
        onLogout: async () => {},
      })
    );
    assert.ok(headerHtml.includes('soc_admin'));
    assert.ok(headerHtml.includes('Sign Out'));
    assert.ok(!headerHtml.includes('Demo (Read-Only)'));
    assert.ok(!headerHtml.includes('Analyst Mode'));

    const sidebarHtml = renderToStaticMarkup(
      React.createElement(Sidebar, {
        currentTab: 'overview',
        onTabChange: () => {},
        mobileOpen: false,
        onMobileClose: () => {},
        backendOnline: true,
        username: 'soc_admin',
        onLogout: async () => {},
      })
    );
    assert.ok(sidebarHtml.includes('soc_admin'));
    assert.ok(sidebarHtml.includes('Sign Out'));
    assert.ok(sidebarHtml.includes('/api/v1'));
    assert.ok(!sidebarHtml.includes('Demo (Read-Only)'));
    assert.ok(!sidebarHtml.includes('127.0.0.1:8080'));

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
