/**
 * Same-origin API configuration and strictly in-memory CSRF / session state helpers.
 * Never persists session cookies, CSRF tokens, or credentials to browser storage.
 */

export const API_BASE_URL = '/api/v1';

let inMemoryCsrfToken: string | null = null;

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

/**
 * Resolve a relative API endpoint onto the same-origin /api/v1 base path.
 */
export function resolveApiUrl(endpoint: string): string {
  if (endpoint.startsWith('/api/v1')) {
    return endpoint;
  }
  const normalizedPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

/**
 * Store or clear the active session's CSRF token in JavaScript memory only.
 */
export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token && token.trim() ? token.trim() : null;
}

/**
 * Retrieve the active in-memory CSRF token.
 */
export function getCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

/**
 * Register a listener invoked whenever an authenticated API call returns HTTP 401.
 */
export function subscribeUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

/**
 * Clear in-memory CSRF token and notify subscribers that the session is no longer valid.
 */
export function notifyUnauthorized(): void {
  setCsrfToken(null);
  unauthorizedListeners.forEach((listener) => listener());
}

/**
 * Build request headers with Content-Type and conditional X-EduSec-CSRF.
 * Attaches X-EduSec-CSRF strictly on state-changing administrator requests
 * (never on GET/HEAD/OPTIONS or /auth/login).
 */
export function buildRequestHeaders(
  method: string,
  endpoint: string,
  customHeaders?: HeadersInit
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (customHeaders) {
    new Headers(customHeaders).forEach((value, key) => {
      headers[key] = value;
    });
  }

  const upperMethod = method.toUpperCase();
  const isStateChanging = upperMethod !== 'GET' && upperMethod !== 'HEAD' && upperMethod !== 'OPTIONS';
  const normalizedUrl = resolveApiUrl(endpoint);
  const isLoginRequest = normalizedUrl === '/api/v1/auth/login';

  if (isStateChanging && !isLoginRequest && inMemoryCsrfToken) {
    headers['X-EduSec-CSRF'] = inMemoryCsrfToken;
  }

  return headers;
}
