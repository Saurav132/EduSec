
/**
 * Centralized API configuration and authentication token management.
 */

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8080'
).replace(/\/$/, '');

const STORAGE_KEY = 'edusec_admin_key';

/**
 * Retrieve the active administrator/analyst key from session storage only.
 * The key is cleared when the browser session ends.
 */
export function getAdminKey(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

/**
 * Store or remove the administrator key in session storage
 * and notify subscribers.
 */
export function setAdminKey(key: string | null): void {
  try {
    if (key && key.trim()) {
      sessionStorage.setItem(STORAGE_KEY, key.trim());
    } else {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/security restrictions in sandboxes.
  }

  // Dispatch event for UI reactivity.
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('edusec-auth-change', {
        detail: { key: key?.trim() || null },
      })
    );
  }
}

/**
 * Build authorization headers for sensitive and administrative mutations.
 */
export function getAuthHeaders(): Record<string, string> {
  const key = getAdminKey();

  if (!key) {
    return {};
  }

  return {
    Authorization: `Bearer ${key}`,
    'X-EduSec-Admin-Key': key,
  };
}
