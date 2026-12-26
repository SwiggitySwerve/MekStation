import type { NextRouter } from 'next/router';

type RouteValue = string | string[] | undefined;
type EncounterRouter = Pick<NextRouter, 'asPath' | 'query'>;

interface BrowserLocation {
  readonly pathname: string;
  readonly search: string;
}

export interface EncounterRouteIdentity {
  readonly encounterId: string | null;
  readonly campaignId: string | null;
  readonly missionId: string | null;
}

export type EncounterForceSelectionSide = 'player' | 'opponent';

/**
 * The campaign and mission an encounter route carries. Links between the
 * encounter pages pass on exactly these values; a blank or placeholder
 * value carries nothing.
 */
export interface EncounterRouteLinkage {
  readonly campaignId?: RouteValue | null;
  readonly missionId?: RouteValue | null;
}

type EncounterSubpage = 'pre-battle' | 'sim' | 'select-force';

export interface EncounterBreadcrumb {
  readonly label: string;
  readonly href?: string;
}

/** The page an encounter is left for. */
export interface EncounterHome {
  readonly backLink: string;
  readonly backLabel: string;
}

/** A campaign's battle leads back to its missions, any other to the list. */
export function encounterHome(campaignId: RouteValue | null): EncounterHome {
  const id = routeValue(campaignId);
  return id
    ? {
        backLink: `/gameplay/campaigns/${encodeURIComponent(id)}/missions`,
        backLabel: 'Back to Missions',
      }
    : { backLink: '/gameplay/encounters', backLabel: 'Back to Encounters' };
}

/**
 * Breadcrumbs ending at the encounter, or, given a child page, at that
 * page with the encounter linking back through `encounterHref`. They start
 * at the campaign the battle belongs to, if there is one.
 */
export function buildEncounterBreadcrumbs(
  encounterName: string,
  campaignId: RouteValue | null,
  childPage?: { readonly label: string; readonly encounterHref: string },
): EncounterBreadcrumb[] {
  const { backLink } = encounterHome(campaignId);
  const id = routeValue(campaignId);
  const trail: EncounterBreadcrumb[] = [
    { label: 'Home', href: '/' },
    { label: 'Gameplay', href: '/gameplay' },
    ...(id
      ? [
          { label: 'Campaigns', href: '/gameplay/campaigns' },
          {
            label: 'Campaign',
            href: `/gameplay/campaigns/${encodeURIComponent(id)}`,
          },
          { label: 'Missions', href: backLink },
        ]
      : [{ label: 'Encounters', href: backLink }]),
  ];
  if (!childPage) {
    return [...trail, { label: encounterName }];
  }
  return [
    ...trail,
    { label: encounterName, href: childPage.encounterHref },
    { label: childPage.label },
  ];
}

export function buildEncounterDetailHref(
  encounterId: string,
  linkage: EncounterRouteLinkage,
): string {
  return buildEncounterHref(encounterId, null, encounterLinkageParams(linkage));
}

export function buildEncounterPreBattleHref(
  encounterId: string,
  linkage: EncounterRouteLinkage,
): string {
  return buildEncounterHref(
    encounterId,
    'pre-battle',
    encounterLinkageParams(linkage),
  );
}

/** The full Quick Sim page for the same route campaign and mission. */
export function buildEncounterQuickSimHref(
  encounterId: string,
  linkage: EncounterRouteLinkage,
): string {
  return buildEncounterHref(
    encounterId,
    'sim',
    encounterLinkageParams(linkage),
  );
}

export function buildEncounterForceSelectionHref(
  encounterId: string,
  side: EncounterForceSelectionSide,
  linkage: EncounterRouteLinkage,
): string {
  const params = encounterLinkageParams(linkage);
  params.set('type', side);
  return buildEncounterHref(encounterId, 'select-force', params);
}

export function encounterRouteIdentityFromRouter(
  router: EncounterRouter,
  browserLocation = currentBrowserLocation(),
): EncounterRouteIdentity {
  return {
    encounterId:
      routeValue(router.query.id) ??
      encounterIdFromPath(browserLocation.pathname) ??
      encounterIdFromPath(router.asPath),
    campaignId:
      routeValue(router.query.campaignId) ??
      searchValue(browserLocation.search, 'campaignId') ??
      searchValue(router.asPath, 'campaignId'),
    missionId:
      routeValue(router.query.missionId) ??
      searchValue(browserLocation.search, 'missionId') ??
      searchValue(router.asPath, 'missionId'),
  };
}

export function encounterForceSelectionSideFromRouter(
  router: EncounterRouter,
  browserLocation = currentBrowserLocation(),
): EncounterForceSelectionSide | null {
  const candidate =
    routeValue(router.query.type) ??
    searchValue(browserLocation.search, 'type') ??
    searchValue(router.asPath, 'type');

  return candidate === 'player' || candidate === 'opponent' ? candidate : null;
}

function routeValue(value: RouteValue | null): string | null {
  const candidate = Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
  const normalized = candidate?.trim() ?? '';
  return normalized.length > 0 && !/^\[[^\]]+\]$/.test(normalized)
    ? normalized
    : null;
}

function encounterIdFromPath(path: string): string | null {
  const segments = path
    .split('?')[0]
    .split('/')
    .filter(Boolean)
    .map(decodePathSegment);
  if (segments[0] !== 'gameplay' || segments[1] !== 'encounters') {
    return null;
  }
  return routeValue(segments[2]);
}

function searchValue(pathOrSearch: string, key: string): string | null {
  const queryIndex = pathOrSearch.indexOf('?');
  const search =
    queryIndex >= 0 ? pathOrSearch.slice(queryIndex + 1) : pathOrSearch;
  return routeValue(new URLSearchParams(search).get(key) ?? undefined);
}

function buildEncounterHref(
  encounterId: string,
  subpage: EncounterSubpage | null,
  params: URLSearchParams,
): string {
  const path = `/gameplay/encounters/${encodeURIComponent(encounterId)}${
    subpage ? `/${subpage}` : ''
  }`;
  const suffix = params.toString();
  return suffix ? `${path}?${suffix}` : path;
}

function encounterLinkageParams(
  linkage: EncounterRouteLinkage,
): URLSearchParams {
  const params = new URLSearchParams();
  const campaignId = routeValue(linkage.campaignId);
  const missionId = routeValue(linkage.missionId);
  if (campaignId) {
    params.set('campaignId', campaignId);
  }
  if (missionId) {
    params.set('missionId', missionId);
  }
  return params;
}

function currentBrowserLocation(): BrowserLocation {
  return typeof window === 'undefined'
    ? { pathname: '', search: '' }
    : { pathname: window.location.pathname, search: window.location.search };
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
