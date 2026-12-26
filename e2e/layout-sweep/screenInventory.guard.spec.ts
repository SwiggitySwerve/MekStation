/**
 * Inventory guard test (design D5/D9, task 3.2).
 *
 * Structural checks only -- no browser navigation, no `page` fixture. Fails
 * the moment `screenInventory.ts` drifts from the manifest or from D9's
 * per-viewport coverage rule, so a new route or a narrowed affordance set
 * cannot silently fall out of the sweep's classification.
 */

import { expect, test } from '@playwright/test';

import appShellRouteManifest from '../app-shell-route-manifest.json';
import {
  ALL_SWEEP_VIEWPORT_LABELS,
  PACK_SEEDED_SWEPT_ENTRIES,
  SCREEN_INVENTORY,
  SWEPT_NOW_ENTRIES,
} from './screenInventory';

/**
 * Every swept screen -- literal-goto (`SWEPT_NOW_ENTRIES`) AND pack-seeded
 * (`PACK_SEEDED_SWEPT_ENTRIES`, task 5.1 flipped these to swept). The
 * e2e-testing spec delta's quarantine-completeness and per-viewport
 * affordance-coverage SHALLs are unqualified by entry class -- a pack-seeded
 * entry is a swept screen and a quarantine entry like any other, so both
 * structural checks below must cover this combined set, not `SWEPT_NOW_ENTRIES`
 * alone.
 */
const ALL_SWEPT_ENTRIES = [...SWEPT_NOW_ENTRIES, ...PACK_SEEDED_SWEPT_ENTRIES];

/** Every manifest primary/recovery/delegated route path or pattern, raw. */
function manifestRoutesRequiringClassification(): readonly string[] {
  return [
    ...appShellRouteManifest.primaryRoutes.map((route) => route.path),
    ...appShellRouteManifest.recoveryRoutes.map((route) => route.path),
    ...appShellRouteManifest.delegatedRoutes.flatMap((group) => group.patterns),
  ];
}

test.describe('Viewport layout sweep -- screen inventory guard', () => {
  test('every manifest route has exactly one inventory classification', () => {
    const coverage = new Map<string, string>();
    for (const entry of SCREEN_INVENTORY) {
      for (const manifestPath of entry.manifestPaths) {
        const existing = coverage.get(manifestPath);
        expect(
          existing,
          `Manifest route "${manifestPath}" is classified by both "${existing}" and "${entry.id}" -- exactly one classification is required`,
        ).toBeUndefined();
        coverage.set(manifestPath, entry.id);
      }
    }

    for (const manifestPath of manifestRoutesRequiringClassification()) {
      expect(
        coverage.has(manifestPath),
        `Manifest route "${manifestPath}" has no inventory classification`,
      ).toBe(true);
    }
  });

  test('every swept screen declares an applicable primary affordance at every sweep viewport', () => {
    expect(ALL_SWEEP_VIEWPORT_LABELS.length).toBe(4);

    for (const entry of ALL_SWEPT_ENTRIES) {
      expect(
        entry.primaryAffordances.length,
        `Swept entry "${entry.id}" declares no primary affordances`,
      ).toBeGreaterThan(0);

      for (const viewport of ALL_SWEEP_VIEWPORT_LABELS) {
        const hasApplicableAffordance = entry.primaryAffordances.some(
          (target) => !target.viewports || target.viewports.includes(viewport),
        );
        expect(
          hasApplicableAffordance,
          `Swept entry "${entry.id}" has no primary affordance applicable at viewport "${viewport}"`,
        ).toBe(true);
      }
    }
  });

  test('classification counts sum to the manifest route arithmetic', () => {
    const counts = new Map<string, number>();
    for (const entry of SCREEN_INVENTORY) {
      counts.set(entry.class, (counts.get(entry.class) ?? 0) + 1);
    }

    // 32 standalone (28 unique primary route files, Guided Battle, the
    // miniature workshop, and the P2P lobby and solo operations refusal states)
    // + 2 recovery + 3 static-catalog + 21 pack-seeded + 15 excluded = 73
    // entries; 3 harness patterns are auto-excluded and never enter the
    // inventory (design D5 context).
    expect(counts.get('standalone')).toBe(32);
    expect(counts.get('recovery')).toBe(2);
    expect(counts.get('static-catalog')).toBe(3);
    expect(counts.get('pack-seeded')).toBe(21);
    expect(counts.get('excluded')).toBe(15);
    expect(SCREEN_INVENTORY.length).toBe(73);
    expect(SWEPT_NOW_ENTRIES.length).toBe(37);
  });
});
