/**
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { isKnownTonnage } from '../knownTonnage';

it('treats a missing or 0 weight as unknown', () => {
  expect(isKnownTonnage(undefined)).toBe(false);
  expect(isKnownTonnage(0)).toBe(false);
});

it('treats any weight above 0 as known', () => {
  expect(isKnownTonnage(0.5)).toBe(true);
  expect(isKnownTonnage(8)).toBe(true);
});
