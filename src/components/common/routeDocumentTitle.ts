/**
 * Route document titles: the single owner of the fallback browser title for
 * each Next.js route pattern. Pages that render their own `<Head><title>`
 * keep their more specific title; this table only fills the gap.
 */

const APP_DOCUMENT_TITLE = 'MekStation';

/** Route pattern (as in `router.pathname`) to its Title Case label. */
const ROUTE_TITLE_LABELS: Readonly<Record<string, string>> = {
  '/': 'Dashboard',
  '/404': 'Page Not Found',
  '/onboarding': 'Onboarding',
  '/settings': 'Settings',
  '/contacts': 'Contacts',
  '/share': 'Share Links',
  '/share/[token]': 'Shared Link',
  '/shared': 'Shared Items',
  '/replay-library': 'Replay Library',
  '/audit/timeline': 'Event Timeline',
  '/compare': 'Unit Comparison',
  '/customizer': 'Customizer',
  '/units': 'My Units',
  '/units/[id]': 'Custom Unit',
  '/compendium': 'Compendium',
  '/compendium/units': 'Unit Database',
  '/compendium/units/[id]': 'Unit',
  '/compendium/equipment': 'Equipment Catalog',
  '/compendium/equipment/[id]': 'Equipment',
  '/compendium/rules': 'Construction Rules',
  '/compendium/rules/[id]': 'Construction Rule',
  '/compendium/chassis': 'Chassis Index',
  '/multiplayer': 'Multiplayer',
  '/multiplayer/joined/[matchId]': 'Campaign Copy',
  '/multiplayer/create': 'Choose Units',
  '/multiplayer/lobby/[roomCode]': 'Multiplayer Lobby',
  '/multiplayer/spectate/[matchId]': 'Spectate Match',
  '/gameplay': 'Gameplay',
  '/gameplay/quick': 'Quick Game',
  '/gameplay/sandbox': 'Sandbox',
  '/gameplay/demo': 'Guided Battle',
  '/gameplay/miniatures': 'Miniature Workshop',
  '/gameplay/pilots': 'Pilot Roster',
  '/gameplay/pilots/create': 'Create Pilot',
  '/gameplay/pilots/[id]': 'Pilot',
  '/gameplay/forces': 'Force Roster',
  '/gameplay/forces/create': 'Create Force',
  '/gameplay/forces/[id]': 'Force',
  '/gameplay/campaigns': 'Campaigns',
  '/gameplay/campaigns/create': 'Create Campaign',
  '/gameplay/campaigns/[id]': 'Campaign',
  '/gameplay/encounters': 'Encounters',
  '/gameplay/encounters/create': 'New Encounter',
  '/gameplay/encounters/[id]': 'Encounter',
  '/gameplay/games': 'Games',
  '/gameplay/games/[id]': 'Game',
  '/gameplay/lobby/[roomCode]': 'Lobby',
  '/gameplay/matches/[id]': 'Match',
};

function formatDocumentTitle(label: string): string {
  return `${label} | ${APP_DOCUMENT_TITLE}`;
}

/**
 * Resolve the browser title for a route pattern: its own label, else the
 * nearest labelled parent (the root only matches exactly), else the app name.
 */
export function resolveRouteDocumentTitle(pathname?: string): string {
  if (!pathname) return APP_DOCUMENT_TITLE;

  const segments = pathname.split(/[?#]/, 1)[0].split('/').filter(Boolean);
  if (segments.length === 0) {
    return formatDocumentTitle(ROUTE_TITLE_LABELS['/']);
  }

  for (let length = segments.length; length > 0; length -= 1) {
    const label = ROUTE_TITLE_LABELS[`/${segments.slice(0, length).join('/')}`];
    if (label) return formatDocumentTitle(label);
  }

  return APP_DOCUMENT_TITLE;
}
