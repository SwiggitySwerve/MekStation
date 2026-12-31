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

/** Keep the start of a press even when its name is known only at release. */
export function observePresses(
  open: (name: string | undefined, start: number) => void,
  hold: () => () => void,
  activate: (name: string) => void,
): void {
  // Both a pointer and Space can stay down well past the quiet window.
  let releasePointer: (() => void) | undefined;
  let releaseSpace: (() => void) | undefined;
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.isTrusted) return;
      open(undefined, event.timeStamp);
      releasePointer = hold();
    },
    true,
  );
  for (const type of ['pointerup', 'pointercancel'])
    window.addEventListener(type, () => releasePointer?.(), true);
  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.isTrusted || event.repeat) return;
      open('Key Press', event.timeStamp);
      if (event.key === ' ') releaseSpace = hold();
    },
    true,
  );
  window.addEventListener(
    'keyup',
    (event) => {
      if (event.key === ' ') releaseSpace?.();
    },
    true,
  );
  window.addEventListener('blur', () => {
    releasePointer?.();
    releaseSpace?.();
  });
  // Only activation names an order. A cancelled touch, a secondary button
  // and a focus change can all start over the same control.
  window.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted) return;
      const name = actionName(event.target);
      if (name) activate(name);
    },
    true,
  );
}

// Even the first path segment or an error's name can be player supplied.
const API_GROUPS = new Set([
  'campaigns',
  'units',
  'matches',
  'multiplayer',
  'replay-library',
]);
const MODEL_GROUPS = new Set([
  'miniatures',
  'miniature-mounts',
  'miniature-weapons',
]);

export function addressKind(input: RequestInfo | URL): string {
  try {
    const address =
      typeof input === 'object' && 'url' in input ? input.url : input;
    const { origin, pathname } = new URL(address, document.baseURI);
    if (origin !== location.origin) return 'resource';
    const [, root, group] = pathname.split('/', 3);
    if (root === 'api') return API_GROUPS.has(group) ? `/api/${group}` : '/api';
    if (MODEL_GROUPS.has(root)) return `/${root}`;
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
