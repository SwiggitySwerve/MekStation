/**
 * Customizer Router Hook
 *
 * Provides URL-based routing for the unit customizer.
 * Enables shareable URLs and direct navigation to specific units/tabs.
 *
 * URL Structure:
 * - /customizer - Main customizer (redirects to active unit or shows empty state)
 * - /customizer/[unitId] - Specific unit (its last tab, or `openingTab`)
 * - /customizer/[unitId]/[tabId] - Specific unit and tab
 */

import type { ParsedUrlQuery } from 'querystring';

import { useRouter } from 'next/router';
import { useCallback, useMemo } from 'react';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';
import { isValidUUID } from '@/utils/uuid';

// =============================================================================
// Types
// =============================================================================

/** The tabs of the 'Mech editor. */
export type CustomizerTabId =
  | 'overview'
  | 'structure'
  | 'armor'
  | 'weapons'
  | 'equipment'
  | 'criticals'
  | 'fluff'
  | 'preview';

/** The tabs only the editors of the other unit families have. */
const FAMILY_TAB_IDS = [
  'turret',
  'velocity',
  'bombs',
  'chassis',
  'squad',
  'manipulators',
  'modularWeapons',
  'apWeapons',
  'jumpUMU',
  'platoon',
  'primaryWeapon',
  'secondaryWeapons',
  'fieldGuns',
  'specialization',
  'mainGun',
] as const;

/** Every tab a customizer address can name. */
export type CustomizerRouteTabId =
  | CustomizerTabId
  | (typeof FAMILY_TAB_IDS)[number];

/** The 'Mech editor's tabs. */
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

/** The tab a newly opened unit starts on. */
export function openingTab(
  unitType: UnitType | undefined,
): CustomizerRouteTabId {
  switch (unitType) {
    case UnitType.BATTLE_ARMOR:
      return 'chassis';
    case UnitType.INFANTRY:
      return 'platoon';
    case UnitType.DROPSHIP:
    case UnitType.JUMPSHIP:
    case UnitType.WARSHIP:
    case UnitType.SPACE_STATION:
      return 'overview';
    default:
      return DEFAULT_TAB;
  }
}

type CustomizerRouteQuery = ParsedUrlQuery | undefined;

/**
 * Parsed route parameters
 */
export interface CustomizerRouteParams {
  /** Unit UUID from URL */
  unitId: string | null;
  /** Tab ID from URL */
  tabId: CustomizerRouteTabId;
  /** Whether the URL explicitly supplied a valid tab segment */
  hasExplicitTab: boolean;
  /** The tab segment as the URL has it, known or not; null without one */
  tabSegment: string | null;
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
  navigateToUnit: (unitId: string, tabId?: CustomizerRouteTabId) => void;
  /** Navigate to the customizer index */
  navigateToIndex: () => void;
  /** Update URL without navigation (for syncing state) */
  syncUrl: (unitId: string, tabId: CustomizerRouteTabId) => void;
  /** Correct the tab in the URL without a step for the Back button */
  replaceTab: (unitId: string, tabId: CustomizerRouteTabId) => void;
}

/**
 * Combined hook return type
 */
export interface CustomizerRouterResult
  extends CustomizerRouteParams, CustomizerRouterActions {}

// =============================================================================
// Validation Helpers
// =============================================================================

/**
 * Check if a string is a tab ID of any unit family's editor
 */
export function isValidTabId(id: string): id is CustomizerRouteTabId {
  return isMechTabId(id) || (FAMILY_TAB_IDS as readonly string[]).includes(id);
}

/** Check if a string is a tab ID of the 'Mech editor. */
export function isMechTabId(id: string): id is CustomizerTabId {
  return (VALID_TAB_IDS as readonly string[]).includes(id);
}

/**
 * Parse and validate tab ID from route
 */
function parseTabId(
  rawTabId: string | string[] | undefined,
): CustomizerRouteTabId {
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
 * const { unitId, tabId, navigateToUnit } = useCustomizerRouter();
 *
 * navigateToUnit('uuid-here', 'armor');
 * ```
 */
export function useCustomizerRouter(): CustomizerRouterResult {
  const router = useRouter();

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
        tabSegment: null,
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
        tabSegment: rawTabId ?? null,
        isValid: false,
        isIndex: false,
        isReady,
      };
    }

    return {
      unitId,
      tabId,
      hasExplicitTab,
      tabSegment: rawTabId ?? null,
      isValid: true,
      isIndex: false,
      isReady,
    };
  }, [router.asPath, router.query, router.isReady, currentBrowserPath]);

  // ==========================================================================
  // Navigation Actions
  // ==========================================================================

  const navigateToUnit = useCallback(
    (unitId: string, tabId: CustomizerRouteTabId = DEFAULT_TAB) => {
      if (!isValidUUID(unitId)) {
        logger.warn('navigateToUnit: Invalid unit ID', unitId);
        return;
      }

      router.push(buildCustomizerUrl(unitId, tabId, router.query), undefined, {
        shallow: true,
      });
    },
    [router],
  );

  const navigateToIndex = useCallback(() => {
    router.push(buildCustomizerIndexUrl(router.query), undefined, {
      shallow: true,
    });
  }, [router]);

  const { unitId: currentUnitId, tabId: currentTabId } = params;

  const syncUrl = useCallback(
    (unitId: string, tabId: CustomizerRouteTabId) => {
      if (!isValidUUID(unitId) || !isValidTabId(tabId)) {
        return;
      }

      // Only sync if the URL doesn't already match
      if (currentUnitId === unitId && currentTabId === tabId) {
        return;
      }

      // Leaving another unit is a step the Back button can undo.
      const url = buildCustomizerUrl(unitId, tabId, router.query);
      if (currentUnitId) {
        router.push(url, undefined, { shallow: true });
      } else {
        router.replace(url, undefined, { shallow: true });
      }
    },
    [router, currentUnitId, currentTabId],
  );

  const replaceTab = useCallback(
    (unitId: string, tabId: CustomizerRouteTabId) => {
      router.replace(
        buildCustomizerUrl(unitId, tabId, router.query),
        undefined,
        { shallow: true },
      );
    },
    [router],
  );

  return {
    ...params,
    navigateToUnit,
    navigateToIndex,
    syncUrl,
    replaceTab,
  };
}

/**
 * Build a customizer URL for a unit
 */
export function buildCustomizerUrl(
  unitId: string,
  tabId?: CustomizerRouteTabId,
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
