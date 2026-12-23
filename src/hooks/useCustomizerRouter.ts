/**
 * Customizer Router Hook
 *
 * Provides URL-based routing for the unit customizer.
 * Enables shareable URLs and direct navigation to specific units/tabs.
 *
 * URL Structure:
 * - /customizer - Main customizer (redirects to active unit or shows empty state)
 * - /customizer/[unitId] - Specific unit (defaults to structure tab)
 * - /customizer/[unitId]/[tabId] - Specific unit and tab
 *
 * @spec openspec/specs/customizer-tabs/spec.md
 */

import type { ParsedUrlQuery } from 'querystring';

import { useRouter } from 'next/router';
import { useCallback, useMemo, useRef } from 'react';

import { logger } from '@/utils/logger';
import { isValidUUID } from '@/utils/uuid';

// =============================================================================
// Types
// =============================================================================

/**
 * Valid customizer tab identifiers
 */
export type CustomizerTabId =
  | 'overview'
  | 'structure'
  | 'armor'
  | 'weapons'
  | 'equipment'
  | 'criticals'
  | 'fluff'
  | 'preview';

/**
 * All valid tab IDs for validation
 */
export const VALID_TAB_IDS: readonly CustomizerTabId[] = [
  'overview',
  'structure',
  'armor',
  'weapons',
  'equipment',
  'criticals',
  'fluff',
  'preview',
] as const;

/**
 * Default tab when none specified
 */
export const DEFAULT_TAB: CustomizerTabId = 'structure';

type CustomizerRouteQuery = ParsedUrlQuery | undefined;

/**
 * Parsed route parameters
 */
export interface CustomizerRouteParams {
  /** Unit UUID from URL */
  unitId: string | null;
  /** Tab ID from URL */
  tabId: CustomizerTabId;
  /** Whether the URL explicitly supplied a valid tab segment */
  hasExplicitTab: boolean;
  /** Whether the route is valid */
  isValid: boolean;
  /** Whether we're on the index page (no unit specified) */
  isIndex: boolean;
  /**
   * Whether the Next router has parsed the URL (`router.isReady`).
   * Until this is true, `router.query` is empty on a full-page load, so
   * `unitId` reads null even for a deep link like `/customizer/<id>/armor`.
   * Consumers MUST NOT run URL<->state sync while this is false — doing so
   * rewrote deep links to the stored active tab (e2e triage RC15).
   */
  isReady: boolean;
}

/**
 * Router actions for navigation
 */
export interface CustomizerRouterActions {
  /** Navigate to a specific unit */
  navigateToUnit: (unitId: string, tabId?: CustomizerTabId) => void;
  /** Navigate to a specific tab (keeps current unit) */
  navigateToTab: (tabId: CustomizerTabId) => void;
  /** Navigate to the customizer index */
  navigateToIndex: () => void;
  /** Update URL without navigation (for syncing state) */
  syncUrl: (unitId: string, tabId: CustomizerTabId) => void;
}

/**
 * Combined hook return type
 */
export interface CustomizerRouterResult
  extends CustomizerRouteParams, CustomizerRouterActions {}

/**
 * Options for the customizer router hook
 */
export interface UseCustomizerRouterOptions {
  /**
   * Fallback unit ID to use when URL has no unit ID.
   * Typically the active tab ID from the tab manager store.
   * Enables tab navigation when on /customizer index page.
   */
  fallbackUnitId?: string | null;
}

// =============================================================================
// Validation Helpers
// =============================================================================

/**
 * Check if a string is a valid tab ID
 */
export function isValidTabId(id: string): id is CustomizerTabId {
  return VALID_TAB_IDS.includes(id as CustomizerTabId);
}

/**
 * Parse and validate tab ID from route
 */
function parseTabId(rawTabId: string | string[] | undefined): CustomizerTabId {
  if (!rawTabId) return DEFAULT_TAB;

  const tabId = Array.isArray(rawTabId) ? rawTabId[0] : rawTabId;

  if (isValidTabId(tabId)) {
    return tabId;
  }

  return DEFAULT_TAB;
}

/**
 * Parse and validate unit ID from route
 */
function parseUnitId(rawUnitId: string | string[] | undefined): string | null {
  if (!rawUnitId) return null;

  const unitId = Array.isArray(rawUnitId) ? rawUnitId[0] : rawUnitId;

  // Validate UUID format
  if (isValidUUID(unitId)) {
    return unitId;
  }

  return null;
}

function appendQuery(path: string, query: CustomizerRouteQuery): string {
  const params = new URLSearchParams();
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (key === 'slug' || value === undefined) continue;
      if (Array.isArray(value)) {
        for (const entry of value) {
          params.append(key, entry);
        }
      } else {
        params.set(key, value);
      }
    }
  }
  const serialized = params.toString();
  return serialized ? `${path}?${serialized}` : path;
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function browserAsPath(): string | null {
  if (typeof window === 'undefined') return null;
  return `${window.location.pathname}${window.location.search}`;
}

function parseCustomizerSlugFromPath(
  asPath: string | undefined,
): string[] | null {
  const path = (asPath ?? browserAsPath())?.split('?')[0] ?? '';
  const segments = path.split('/').filter(Boolean).map(decodePathSegment);
  if (segments[0] !== 'customizer') return null;
  if (
    segments.some((segment) => segment.startsWith('[') && segment.endsWith(']'))
  ) {
    return null;
  }
  return segments.slice(1);
}

// =============================================================================
// Hook Implementation
// =============================================================================

/**
 * Hook for managing customizer URL routing
 *
 * Usage:
 * ```tsx
 * // Basic usage
 * const { unitId, tabId, navigateToUnit, navigateToTab } = useCustomizerRouter();
 *
 * // With fallback for index page navigation
 * const { navigateToTab } = useCustomizerRouter({ fallbackUnitId: activeTabId });
 *
 * // Navigate to a specific unit
 * navigateToUnit('uuid-here', 'armor');
 *
 * // Change tabs (stays on current unit, or uses fallback)
 * navigateToTab('weapons');
 * ```
 */
export function useCustomizerRouter(
  options: UseCustomizerRouterOptions = {},
): CustomizerRouterResult {
  const { fallbackUnitId } = options;
  const router = useRouter();
  const isNavigatingRef = useRef(false);

  const currentBrowserPath = browserAsPath();

  // Parse route parameters
  const params = useMemo((): CustomizerRouteParams => {
    // Handle catch-all route: /customizer/[[...slug]]
    const parsedPathSlug =
      parseCustomizerSlugFromPath(router.asPath) ??
      parseCustomizerSlugFromPath(currentBrowserPath ?? undefined);
    const { slug } = router.query;
    const routeSlug =
      Array.isArray(slug) &&
      !slug.some((segment) => segment.startsWith('[') && segment.endsWith(']'))
        ? slug
        : (parsedPathSlug ?? []);
    const isReady = router.isReady || parsedPathSlug !== null;

    if (routeSlug.length === 0) {
      // /customizer - index page (or a not-yet-parsed deep link when
      // `isReady` is false — consumers gate on `isReady` to tell apart).
      return {
        unitId: null,
        tabId: DEFAULT_TAB,
        hasExplicitTab: false,
        isValid: true,
        isIndex: true,
        isReady,
      };
    }

    // /customizer/[unitId] or /customizer/[unitId]/[tabId]
    const rawUnitId = routeSlug[0];
    const rawTabId = routeSlug[1];
    const hasExplicitTab = rawTabId !== undefined && isValidTabId(rawTabId);

    const unitId = parseUnitId(rawUnitId);
    const tabId = parseTabId(rawTabId);

    // Invalid unit ID in URL
    if (!unitId) {
      return {
        unitId: null,
        tabId: DEFAULT_TAB,
        hasExplicitTab,
        isValid: false,
        isIndex: false,
        isReady,
      };
    }

    return {
      unitId,
      tabId,
      hasExplicitTab,
      isValid: true,
      isIndex: false,
      isReady,
    };
  }, [router.asPath, router.query, router.isReady, currentBrowserPath]);

  // ==========================================================================
  // Navigation Actions
  // ==========================================================================

  const navigateToUnit = useCallback(
    (unitId: string, tabId: CustomizerTabId = DEFAULT_TAB) => {
      if (!isValidUUID(unitId)) {
        logger.warn('navigateToUnit: Invalid unit ID', unitId);
        return;
      }

      isNavigatingRef.current = true;
      router.push(buildCustomizerUrl(unitId, tabId, router.query), undefined, {
        shallow: true,
      });
    },
    [router],
  );

  const navigateToTab = useCallback(
    (tabId: CustomizerTabId) => {
      // Use URL unit ID first, then fallback to provided unit ID (e.g., active tab)
      const effectiveUnitId =
        params.unitId ||
        (fallbackUnitId && isValidUUID(fallbackUnitId) ? fallbackUnitId : null);

      if (!effectiveUnitId) {
        logger.warn('navigateToTab: No current unit and no valid fallback');
        return;
      }

      if (!isValidTabId(tabId)) {
        logger.warn('navigateToTab: Invalid tab ID', tabId);
        return;
      }

      isNavigatingRef.current = true;
      router.push(
        buildCustomizerUrl(effectiveUnitId, tabId, router.query),
        undefined,
        {
          shallow: true,
        },
      );
    },
    [router, params.unitId, fallbackUnitId],
  );

  const navigateToIndex = useCallback(() => {
    isNavigatingRef.current = true;
    router.push(buildCustomizerIndexUrl(router.query), undefined, {
      shallow: true,
    });
  }, [router]);

  const syncUrl = useCallback(
    (unitId: string, tabId: CustomizerTabId) => {
      if (!isValidUUID(unitId) || !isValidTabId(tabId)) {
        return;
      }

      // Only sync if the URL doesn't already match
      if (params.unitId === unitId && params.tabId === tabId) {
        return;
      }

      isNavigatingRef.current = true;
      router.replace(
        buildCustomizerUrl(unitId, tabId, router.query),
        undefined,
        {
          shallow: true,
        },
      );
    },
    [router, params.unitId, params.tabId],
  );

  return {
    ...params,
    navigateToUnit,
    navigateToTab,
    navigateToIndex,
    syncUrl,
  };
}

/**
 * Build a customizer URL for a unit
 */
export function buildCustomizerUrl(
  unitId: string,
  tabId?: CustomizerTabId,
  query?: CustomizerRouteQuery,
): string {
  if (tabId && isValidTabId(tabId)) {
    return appendQuery(`/customizer/${unitId}/${tabId}`, query);
  }
  return appendQuery(`/customizer/${unitId}`, query);
}

export function buildCustomizerIndexUrl(query?: CustomizerRouteQuery): string {
  return appendQuery('/customizer', query);
}

/**
 * Build a shareable URL for the current origin
 */
export function buildShareableUrl(
  unitId: string,
  tabId?: CustomizerTabId,
): string {
  if (typeof window === 'undefined') {
    return buildCustomizerUrl(unitId, tabId);
  }
  return `${window.location.origin}${buildCustomizerUrl(unitId, tabId)}`;
}
