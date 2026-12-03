import type { NavigationTab } from '../types';

const VALID_TABS: ReadonlySet<NavigationTab> = new Set([
  'overview',
  'events',
  'alerts',
  'incidents',
]);

export interface NavigationRouteState {
  tab: NavigationTab;
  eventId: string | null;
}

/**
 * Parses navigation tab and selected Security Event ID from a URL query string.
 * When an event ID is present without a valid tab, defaults cleanly to the Events tab.
 */
export function readNavigationFromSearch(search: string): NavigationRouteState {
  try {
    const params = new URLSearchParams(search || '');
    const rawEvent = params.get('event')?.trim() || null;
    const rawTab = params.get('tab')?.trim() as NavigationTab | undefined;

    if (rawEvent) {
      return {
        tab: rawTab && VALID_TABS.has(rawTab) ? rawTab : 'events',
        eventId: rawEvent,
      };
    }

    return {
      tab: rawTab && VALID_TABS.has(rawTab) ? rawTab : 'overview',
      eventId: null,
    };
  } catch {
    return { tab: 'overview', eventId: null };
  }
}

/**
 * Builds a clean relative URL preserving pathname/hash and updating tab/event query params.
 */
export function buildNavigationRelativeUrl(
  pathname: string,
  search: string,
  hash: string,
  tab: NavigationTab,
  eventId: string | null
): string {
  const params = new URLSearchParams(search || '');

  if (tab === 'overview' && !eventId) {
    params.delete('tab');
  } else {
    params.set('tab', tab);
  }

  if (eventId && eventId.trim()) {
    params.set('event', eventId.trim());
    params.set('tab', 'events');
  } else {
    params.delete('event');
  }

  const query = params.toString();
  return `${pathname || '/'}${query ? `?${query}` : ''}${hash || ''}`;
}
