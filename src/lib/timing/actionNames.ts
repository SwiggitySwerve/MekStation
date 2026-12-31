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
