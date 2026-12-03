import { apiClient, ApiError } from '../api/client';
import { setCsrfToken, subscribeUnauthorized } from '../api/config';
import type { AuthSession } from '../types';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error';

export interface AuthState {
  status: AuthStatus;
  username: string | null;
  expiresAt: string | null;
  errorMessage: string | null;
}

type StateListener = (state: AuthState) => void;

export interface AuthApiAdapter {
  getAuthMe: () => Promise<AuthSession>;
  login: (username: string, password: string) => Promise<AuthSession>;
  logout: () => Promise<unknown>;
}

const DEFAULT_STATE: AuthState = {
  status: 'loading',
  username: null,
  expiresAt: null,
  errorMessage: null,
};

/**
 * Deduplicated, strictly in-memory authentication state controller.
 * Ensures concurrent mount/restore calls share one /api/v1/auth/me request and
 * transitions cleanly to unauthenticated on HTTP 401 or logout.
 */
export class AuthStateController {
  private state: AuthState = { ...DEFAULT_STATE };
  private listeners = new Set<StateListener>();
  private inFlightRestore: Promise<AuthState> | null = null;
  private api: AuthApiAdapter;
  private unsubscribeUnauthorized: () => void;

  constructor(api: AuthApiAdapter = apiClient) {
    this.api = api;
    this.unsubscribeUnauthorized = subscribeUnauthorized(() => {
      this.handleUnauthorized();
    });
  }

  getState(): AuthState {
    return this.state;
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.unsubscribeUnauthorized();
    this.listeners.clear();
  }

  private setState(next: AuthState): AuthState {
    this.state = next;
    this.listeners.forEach((listener) => listener(next));
    return next;
  }

  handleUnauthorized(message?: string): void {
    setCsrfToken(null);
    this.setState({
      status: 'unauthenticated',
      username: null,
      expiresAt: null,
      errorMessage: message || null,
    });
  }

  async restoreSession(): Promise<AuthState> {
    if (this.inFlightRestore) {
      return this.inFlightRestore;
    }

    this.setState({
      status: 'loading',
      username: null,
      expiresAt: null,
      errorMessage: null,
    });

    const restorePromise = (async (): Promise<AuthState> => {
      try {
        const session = await this.api.getAuthMe();
        if (session && session.authenticated) {
          setCsrfToken(session.csrf_token || null);
          return this.setState({
            status: 'authenticated',
            username: session.username,
            expiresAt: session.expires_at,
            errorMessage: null,
          });
        }
        setCsrfToken(null);
        return this.setState({
          status: 'unauthenticated',
          username: null,
          expiresAt: null,
          errorMessage: null,
        });
      } catch (err) {
        setCsrfToken(null);
        if (err instanceof ApiError && err.status === 401) {
          return this.setState({
            status: 'unauthenticated',
            username: null,
            expiresAt: null,
            errorMessage: null,
          });
        }
        const detail =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to reach the EduSec backend service.';
        return this.setState({
          status: 'error',
          username: null,
          expiresAt: null,
          errorMessage: detail,
        });
      } finally {
        this.inFlightRestore = null;
      }
    })();

    this.inFlightRestore = restorePromise;
    return restorePromise;
  }

  async login(username: string, password: string): Promise<void> {
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      throw new Error('Please enter both username and password.');
    }

    try {
      const session = await this.api.login(trimmedUser, password);
      if (!session || !session.authenticated) {
        setCsrfToken(null);
        throw new Error('Invalid username or password.');
      }
      setCsrfToken(session.csrf_token || null);
      this.setState({
        status: 'authenticated',
        username: session.username,
        expiresAt: session.expires_at,
        errorMessage: null,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          throw new Error('Invalid username or password.');
        }
        if (err.status === 429) {
          throw new Error('Too many authentication attempts. Please wait a minute and try again.');
        }
        if (err.status === 403) {
          throw new Error('Access blocked by origin or proxy policy. Refresh and try again.');
        }
        if (err.status === 0 || err.status >= 500) {
          throw new Error('Unable to reach the authentication service. Please try again shortly.');
        }
      }
      if (err instanceof Error) {
        throw err;
      }
      throw new Error('Authentication failed.');
    }
  }

  async logout(): Promise<void> {
    try {
      await this.api.logout();
    } catch {
      // Even if network/401 occurs during logout, clear local authentication state safely.
    } finally {
      setCsrfToken(null);
      this.setState({
        status: 'unauthenticated',
        username: null,
        expiresAt: null,
        errorMessage: null,
      });
    }
  }
}
