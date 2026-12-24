/**
 * Viewport layout sweep (design D5/D6/D9/D10, tasks 3.3/5.1).
 *
 * Three groups of screens, one `test()` per screen:
 *  - The directly navigable screens (standalone + recovery +
 *    static-catalog): each test navigates once, then loops the four
 *    canonical sweep viewports (`SWEEP_VIEWPORTS`).
 *  - The 17 navigation-pack-seeded campaign screens (task 5.1, design D5/D10a):
 *    one `loadCampaignPack('navigation-briefing', ...)` call per worker
 *    (`test.beforeAll`, amortized across every test in the describe block --
 *    "seed once, sweep many"), then 16 direct-`goto` subroutes against the
 *    stamped campaign id read from the loader's post-navigation URL, plus
 *    the mission-launch screen reached by front-door in-page discovery from
 *    the pack-seeded missions screen (goto missions, click the mission's
 *    launch-briefing affordance -- never construct a mission id, never
 *    actuate the launch control itself).
 *  - The 1 combat-pack-seeded game session screen (task 5.1, design D5):
 *    `loadEncounterPack('combat-midbattle', ...)` per test (a single screen,
 *    no amortization to do).
 *
 * Every screen loops the same four sweep viewports, asserting at each width:
 * no horizontal overflow, no overlap among the declared check-target group,
 * the viewport-applicable primary affordance is clickable, and (where
 * declared) the canvas locator renders non-blank. Screens flagged
 * `remountPerViewport` re-navigate at every width instead of resizing in
 * place (design R3 -- mount-bound viewport branching).
 *
 * Quarantine entries (design D5) convert a documented pre-existing violation
 * into a visible, annotated skip of exactly the named check at the named
 * viewport -- never a silent filter, never a helper-side weakening. Nothing
 * here fixes a layout bug (Non-Goals): a real violation found here either
 * gets quarantined with a reason + follow-up, or the screen stays red until
 * a future change fixes it.
 *
 * All pack-seeded state enters through the W4 front-door loaders exclusively
 * (`e2e/helpers/scenarioPackLoading.ts`) -- no store injection, no
 * hand-seeded rows, no pack payload file read from this spec. Teardown rides
 * the loaders' own row-tracking `test.afterAll` (registered at import time by
 * `scenarioPackLoading.ts` itself).
 *
 * No screenshot-diff assertions anywhere in this spec (Non-Goals) -- every
 * check is DOM-geometry or color/contrast-diversity, never a pixel/baseline
 * comparison.
 */

import { expect, test, type Page } from '@playwright/test';

import { HOSTED_COOP_MATCH_KEY_PREFIX } from '../../packages/play/src/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  expectClickable,
  expectNoHorizontalOverflow,
  expectNonBlankRender,
  expectNoOverlap,
  hexMapNonBoardMask,
  SWEEP_VIEWPORTS,
  type SweepViewport,
  type LayoutOverlapTarget,
} from '../helpers/layout';
import {
  loadCampaignPack,
  loadEncounterPack,
} from '../helpers/scenarioPackLoading';
import { waitForPageReady } from '../helpers/wait';
import {
  encounterPackSeededEntries,
  groupPackSeededEntriesByPack,
} from './packSeededGroups';
import {
  PACK_SEEDED_SWEPT_ENTRIES,
  SWEPT_NOW_ENTRIES,
  type CheckTarget,
  type LayoutCheckKind,
  type QuarantineEntry,
  type SweepViewportLabel,
} from './screenInventory';

/**
 * Settle delay after a `setViewportSize` resize, before asserting layout.
 * `useDeviceType`'s reactive resize listener debounces at 150ms
 * (`src/hooks/useDeviceType.ts`); this gives reactive viewport-branching
 * components and CSS transitions time to finish before a measurement.
 */
const VIEWPORT_SETTLE_MS = 300;

/**
 * Guided Battle and live combat share the hex map. The canvas check
 * measures it with `hexMapNonBoardMask` so only the board
 * counts. Its board alone is smaller than the helper's default 150 at this
 * sweep's map panel sizes. Board-only numbers, CI (Linux) Chromium, row
 * 2.7.34 phase 1 (battle-campaign/nonblank/PHASE1.md):
 * - good board 57 / 230 / 190 / 144 at 375 / 768 / 1024 / 1280;
 * - the 2.7.23 bad render (b30a06441) 23 at 375;
 * - a blank board 0 at every size.
 * 40 sits between the bad case and the weakest good case. It is a blank-or-
 * broken-render bar, not a framing check: an off-centre default camera after
 * a resize (row 2.7.35) is covered by #3570's re-fit fix and its tests, not
 * by this number.
 */
const HEX_MAP_BOARD_MIN_CONTRASTED_PIXELS = 40;

/** True when a declared check target is applicable at the given sweep viewport. */
function isApplicableAt(
  target: { readonly viewports?: readonly SweepViewportLabel[] },
  viewport: SweepViewportLabel,
): boolean {
  return !target.viewports || target.viewports.includes(viewport);
}

/**
 * The common shape both `SweptScreenEntry` (literal-goto) and
 * `PackSeededScreenEntry` (pack-seeded, task 5.1) satisfy structurally --
 * everything the per-viewport check loop needs, independent of how the
 * screen was navigated to.
 */
interface SweepCheckable {
  readonly id: string;
  readonly label: string;
  readonly primaryAffordances: readonly CheckTarget[];
  readonly overlapTargets: readonly CheckTarget[];
  readonly canvasLocator?: CheckTarget;
  readonly quarantine?: readonly QuarantineEntry[];
}

/** Find a quarantine entry matching this viewport + check, if any. */
function findQuarantine(
  entry: SweepCheckable,
  viewport: SweepViewportLabel,
  check: LayoutCheckKind,
): QuarantineEntry | undefined {
  return (entry.quarantine ?? []).find(
    (quarantineEntry) =>
      quarantineEntry.viewport === viewport && quarantineEntry.check === check,
  );
}

/**
 * Run the four layout-invariant checks (overflow, overlap, clickable
 * primary affordance, optional non-blank canvas render) for one screen at
 * one already-resized viewport -- shared by every screen class (literal-goto
 * and pack-seeded alike) so the assertion logic exists exactly once.
 */
async function runViewportChecks(
  page: Page,
  entry: SweepCheckable,
  viewport: SweepViewport & { readonly label: SweepViewportLabel },
): Promise<void> {
  const screenLabel = `${entry.label} @ ${viewport.label}`;

  // --- overflow -------------------------------------------------------
  const overflowQuarantine = findQuarantine(entry, viewport.label, 'overflow');
  if (overflowQuarantine) {
    test.info().annotations.push({
      type: 'quarantine',
      description: `overflow @ ${viewport.label}: ${overflowQuarantine.reason} (follow-up: ${overflowQuarantine.followUp})`,
    });
  } else {
    await expectNoHorizontalOverflow(page, screenLabel);
  }

  // --- overlap ----------------------------------------------------------
  const applicableOverlapTargets: LayoutOverlapTarget[] = entry.overlapTargets
    .filter((target) => isApplicableAt(target, viewport.label))
    .map((target) => ({
      locator: target.resolve(page),
      label: target.label,
    }));

  const overlapQuarantine = findQuarantine(entry, viewport.label, 'overlap');
  if (overlapQuarantine) {
    test.info().annotations.push({
      type: 'quarantine',
      description: `overlap @ ${viewport.label}: ${overlapQuarantine.reason} (follow-up: ${overlapQuarantine.followUp})`,
    });
  } else if (applicableOverlapTargets.length > 0) {
    await expectNoOverlap(applicableOverlapTargets, screenLabel);
  }

  // --- clickable (primary affordance) ------------------------------------
  const applicablePrimaryAffordance = entry.primaryAffordances.find((target) =>
    isApplicableAt(target, viewport.label),
  );
  // Design D9 rule 1 enforces that every swept entry has an applicable
  // primary affordance at every sweep viewport -- the inventory guard now
  // proves this statically for both the directly navigable entries and the
  // pack-seeded entries (screenInventory.guard.spec.ts's `ALL_SWEPT_ENTRIES`
  // union). This runtime throw stays as a defensive re-assertion for both.
  if (!applicablePrimaryAffordance) {
    throw new Error(
      `${entry.id} has no primary affordance applicable at ${viewport.label}`,
    );
  }

  const clickableQuarantine = findQuarantine(
    entry,
    viewport.label,
    'clickable',
  );
  if (clickableQuarantine) {
    test.info().annotations.push({
      type: 'quarantine',
      description: `clickable @ ${viewport.label}: ${clickableQuarantine.reason} (follow-up: ${clickableQuarantine.followUp})`,
    });
  } else {
    await expectClickable(
      applicablePrimaryAffordance.resolve(page),
      `${screenLabel} primary affordance (${applicablePrimaryAffordance.label})`,
    );
  }

  // --- non-blank render (optional canvas locator) --------------------------
  if (
    entry.canvasLocator &&
    isApplicableAt(entry.canvasLocator, viewport.label)
  ) {
    const nonBlankQuarantine = findQuarantine(
      entry,
      viewport.label,
      'non-blank-render',
    );
    if (nonBlankQuarantine) {
      test.info().annotations.push({
        type: 'quarantine',
        description: `non-blank-render @ ${viewport.label}: ${nonBlankQuarantine.reason} (follow-up: ${nonBlankQuarantine.followUp})`,
      });
    } else {
      const canvas = entry.canvasLocator.resolve(page);
      await expectNonBlankRender(
        canvas,
        `${screenLabel} canvas (${entry.canvasLocator.label})`,
        {
          mask: hexMapNonBoardMask(canvas),
          minContrastedPixels: HEX_MAP_BOARD_MIN_CONTRASTED_PIXELS,
        },
      );
    }
  }
}

// =============================================================================
// Group 1: directly navigable screens.
// =============================================================================

test.describe('Viewport layout sweep', () => {
  for (const entry of SWEPT_NOW_ENTRIES) {
    test(`${entry.label} [${entry.id}]`, async ({ page }) => {
      test.setTimeout(60_000);

      if (!entry.remountPerViewport) {
        await page.goto(entry.goto, { waitUntil: 'domcontentloaded' });
        await waitForPageReady(page);
      }

      for (const viewport of SWEEP_VIEWPORTS) {
        if (entry.remountPerViewport) {
          await page.setViewportSize({
            width: viewport.width,
            height: viewport.height,
          });
          await page.goto(entry.goto, { waitUntil: 'domcontentloaded' });
          await waitForPageReady(page);
        } else {
          await page.setViewportSize({
            width: viewport.width,
            height: viewport.height,
          });
          await page.waitForTimeout(VIEWPORT_SETTLE_MS);
        }

        await runViewportChecks(page, entry, viewport);
      }
    });
  }
});

/**
 * Extract the campaign id from a `/gameplay/campaigns/{id}[/...]` pathname --
 * the front-door observable the e2e-testing spec delta names ("the
 * identifier SHALL come from the loader's post-navigation URL"). Reading
 * this instead of `loadCampaignPack`'s return value keeps the sweep
 * decoupled from the loader: it only promises that `page.goto` lands on the
 * target route, and nothing about its return shape.
 */
function campaignIdFromUrl(url: string): string | undefined {
  const segments = new URL(url).pathname.split('/').filter(Boolean);
  const campaignsIndex = segments.indexOf('campaigns');
  if (campaignsIndex === -1 || campaignsIndex + 1 >= segments.length) {
    return undefined;
  }
  return segments[campaignsIndex + 1];
}

// =============================================================================
// Group 2: the campaign-pack-seeded screens (task 5.1, design D5/D10a;
// umbrella 19.4 finding #39).
//
// ONE DESCRIBE BLOCK PER CAMPAIGN PACK, built from
// `groupPackSeededEntriesByPack` rather than a `pack === 'navigation'`
// filter written here. That literal is what lost two routes: when
// `/gameplay/campaigns/[id]` and `/gameplay/campaigns/[id]/finances` were
// repointed at the co-op packs so the co-op surfaces would mount, they
// matched no block at all and the sweep quietly shrank from 51 screens to
// 49. Grouping by whatever packs the inventory actually names means a
// future repoint adds a block instead of dropping a screen, and the Jest
// guard (`src/__tests__/browser-tests/packSeededSweepCoverage.test.ts`)
// reads the same function to prove it.
//
// Each group makes one `loadCampaignPack` call per worker (test.beforeAll),
// amortized across that pack's direct-goto subroutes plus any
// in-page-discovery screen it seeds -- "seed once, sweep many". The stamped
// campaign id is read from the loader's post-navigation URL
// (`campaignIdFromUrl` above) -- the one consumer-visible id surface the
// scenario-packs spec's Front-Door Loading Contract actually promises
// (design D5). The loader's return value is never read here: it is an
// uncontracted loader-implementation surface (task 5.1, e2e-testing spec
// delta "Dynamic segments come from front-door observables").
// =============================================================================

for (const group of groupPackSeededEntriesByPack(PACK_SEEDED_SWEPT_ENTRIES)) {
  test.describe(`Viewport layout sweep -- pack-seeded (${group.packId})`, () => {
    let campaignId: string | undefined;
    // What the seeding browser remembers of hosting the pack's co-op session.
    // Each screen opens in a new browser, which is the host only with it.
    let hosted: { name: string; value: string }[] = [];

    test.beforeAll(async ({ browser }, testInfo) => {
      const context = await browser.newContext();
      const seedPage = await context.newPage();
      await loadCampaignPack(seedPage, group.campaignPackId, {
        workerIndex: testInfo.workerIndex,
      });
      // Read the stamped campaign id from the loader's post-navigation URL --
      // never from the loader's return value (see the module-header comment
      // and `campaignIdFromUrl` above).
      campaignId = campaignIdFromUrl(seedPage.url());
      const { origins } = await context.storageState();
      hosted = origins
        .flatMap((origin) => origin.localStorage)
        .filter(({ name }) => name.startsWith(HOSTED_COOP_MATCH_KEY_PREFIX));
      await context.close();
    });

    test.beforeEach(async ({ page }) => {
      await page.addInitScript((entries) => {
        for (const { name, value } of entries)
          window.localStorage.setItem(name, value);
      }, hosted);
    });

    for (const entry of group.entries.filter(
      (candidate) => candidate.navigation === 'direct-goto',
    )) {
      test(`${entry.label} [${entry.id}]`, async ({ page }) => {
        test.setTimeout(60_000);
        if (!campaignId) {
          throw new Error(
            `${entry.id}: ${group.campaignPackId} pack was not loaded (test.beforeAll did not set campaignId)`,
          );
        }
        if (!entry.routeTemplate) {
          throw new Error(
            `${entry.id}: direct-goto pack-seeded entry declares no routeTemplate`,
          );
        }

        await page.goto(entry.routeTemplate.replace('{id}', campaignId), {
          waitUntil: 'domcontentloaded',
        });
        await waitForPageReady(page);

        for (const viewport of SWEEP_VIEWPORTS) {
          await page.setViewportSize({
            width: viewport.width,
            height: viewport.height,
          });
          await page.waitForTimeout(VIEWPORT_SETTLE_MS);
          await runViewportChecks(page, entry, viewport);
        }
      });
    }

    // In-page-discovery screens (design D10a): reached by front-door
    // discovery from this pack's missions screen, never by constructing a
    // mission id, and never by actuating the launch control
    // (`launch-mission-direct`). The discovery click targets the mission's
    // own `mission-launch-{missionId}` link (missions.tsx), landing on the
    // briefing route exactly as a user would, mirroring
    // `navigation-briefing.parity.spec.ts`'s own discovery. Today only the
    // navigation pack seeds one; the loop means a co-op pack that seeds a
    // mission gets the same treatment without another bespoke block.
    for (const entry of group.entries.filter(
      (candidate) => candidate.navigation === 'in-page-discovery',
    )) {
      test(`${entry.label} [${entry.id}]`, async ({ page }) => {
        test.setTimeout(60_000);
        if (!campaignId) {
          throw new Error(
            `${entry.id}: ${group.campaignPackId} pack was not loaded (test.beforeAll did not set campaignId)`,
          );
        }

        await page.goto(`/gameplay/campaigns/${campaignId}/missions`, {
          waitUntil: 'domcontentloaded',
        });
        await waitForPageReady(page);

        const launchDiscoveryLink = page
          .locator('[data-testid^="mission-launch-"]')
          .first();
        await expect(launchDiscoveryLink).toBeVisible({ timeout: 20_000 });
        await launchDiscoveryLink.click();
        await waitForPageReady(page);

        for (const viewport of SWEEP_VIEWPORTS) {
          await page.setViewportSize({
            width: viewport.width,
            height: viewport.height,
          });
          await page.waitForTimeout(VIEWPORT_SETTLE_MS);
          await runViewportChecks(page, entry, viewport);
        }
      });
    }
  });
}

// =============================================================================
// Group 3: the combat-pack-seeded game session screens (task 5.1, design D5).
// `loadEncounterPack` runs once per test -- a single screen today, so there
// is no amortization to do. Selected by `encounterPackSeededEntries`, which
// is a POSITIVE filter on the combat pack rather than "whatever the campaign
// grouping did not claim": an entry naming an unknown pack must fall out of
// both sides and turn the coverage guard red, not get swept here by default.
// =============================================================================

test.describe('Viewport layout sweep -- pack-seeded (combat)', () => {
  for (const entry of encounterPackSeededEntries(PACK_SEEDED_SWEPT_ENTRIES)) {
    test(`${entry.label} [${entry.id}]`, async ({ page }, testInfo) => {
      test.setTimeout(60_000);

      await loadEncounterPack(page, 'combat-midbattle', {
        workerIndex: testInfo.workerIndex,
      });

      for (const viewport of SWEEP_VIEWPORTS) {
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height,
        });
        await page.waitForTimeout(VIEWPORT_SETTLE_MS);
        await runViewportChecks(page, entry, viewport);
      }
    });
  }
});
