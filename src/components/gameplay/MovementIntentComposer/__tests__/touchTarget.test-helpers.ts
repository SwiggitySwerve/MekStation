/**
 * Coarse-pointer touch-target assertion for the movement dock. Unprefixed
 * sizing is what coarse (and unknown) pointers get, so it must reach 44px;
 * the dense desktop sizing may only appear behind a `pointer-fine:` variant.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

const TOUCH_HEIGHT = /^(min-h-11|h-11|size-11)$/;
const TOUCH_WIDTH = /^(min-w-11|w-11|size-11)$/;
const SUB_TOUCH_SIZE = /^(min-h|h|min-w|w|size)-([0-9]|10)(\.5)?$/;

export function expectCoarseTouchTarget(
  element: HTMLElement,
  { width = false }: { readonly width?: boolean } = {},
): void {
  const classes = element.className.split(/\s+/).filter(Boolean);
  expect(classes.some((name) => TOUCH_HEIGHT.test(name))).toBe(true);
  if (width) expect(classes.some((name) => TOUCH_WIDTH.test(name))).toBe(true);
  expect(classes.filter((name) => SUB_TOUCH_SIZE.test(name))).toEqual([]);
}
