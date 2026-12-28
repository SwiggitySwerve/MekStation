/**
 * The one look of a chosen thing among several (`DESIGN-SYSTEM.md`): accent
 * edge and tint. Never a fill, which is the look of the next step.
 */

/** For a `Button` that says its state with `aria-pressed`. */
export const pressedTint =
  'aria-pressed:border-accent aria-pressed:bg-accent/15 aria-pressed:text-accent';

/** Edge and surface of a card or row that is chosen as a whole. */
export function choiceClasses(chosen: boolean): string {
  return chosen
    ? 'border border-accent bg-accent/15'
    : 'border border-edge-press bg-surface-base hover:border-accent hover:bg-surface-raised';
}
