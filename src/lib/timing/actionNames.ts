/**
 * What the player pressed, as a fixed name. An element's own words and ids can
 * name a unit or a player, so they never reach a record.
 */
export const ACTION_NAMES: readonly (readonly [
  testId: string,
  name: string,
])[] = [
  ['volley-fire-button', 'Fire'],
  ['volley-hold-fire-button', 'Hold Fire'],
  ['movement-lock-in-btn', 'Commit Move'],
  ['pass-activation', 'Pass Activation'],
  ['budget-option-', 'Choose Speed'],
  ['weapon-pick-', 'Choose Weapon'],
  ['unit-token-', 'Choose Unit'],
  ['lock-facing', 'Lock Facing'],
  ['sp-advance-phase-button', 'End Phase'],
  ['interactive-skirmish-btn', 'Open Board'],
  ['advance-day-btn', 'Advance Day'],
  ['campaign-card-', 'Open Campaign'],
  ['replay-watch-', 'Open Recording'],
  ['hex-grid', 'Press on Map'],
];

/** The name of a press on `target`, or undefined for any other element. */
export function actionName(target: EventTarget | null): string | undefined {
  if (!(target instanceof Element)) return undefined;
  return ACTION_NAMES.find(([testId]) =>
    target.closest(`[data-testid^="${testId}"]`),
  )?.[1];
}

// Even the first path segment or an error's name can be player supplied.
const REQUEST_GROUPS = [
  '/api/campaigns',
  '/api/units',
  '/api/matches',
  '/api/multiplayer',
  '/api/replay-library',
  '/api',
  '/miniatures',
  '/miniature-mounts',
  '/miniature-weapons',
];

export function addressKind(input: RequestInfo | URL): string {
  try {
    const address =
      typeof input === 'object' && 'url' in input ? input.url : input;
    const { origin, pathname } = new URL(address, document.baseURI);
    if (origin === location.origin)
      return (
        REQUEST_GROUPS.find(
          (group) => pathname === group || pathname.startsWith(group + '/'),
        ) ?? 'resource'
      );
  } catch {
    // Leave invalid addresses to fetch so its caller gets the usual rejection.
  }
  return 'resource';
}

export function errorKind(error: unknown): string {
  if (!(error instanceof Error || error instanceof DOMException))
    return typeof error;
  if (error.name === 'AbortError') return 'AbortError';
  if (error instanceof TypeError) return 'TypeError';
  if (error instanceof SyntaxError) return 'SyntaxError';
  if (error instanceof RangeError) return 'RangeError';
  if (error instanceof ReferenceError) return 'ReferenceError';
  return 'Error';
}
