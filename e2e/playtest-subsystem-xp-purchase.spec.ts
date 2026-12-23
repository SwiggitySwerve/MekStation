/**
 * W6 Group 4 — XP / ability purchase subsystem validation (task 4.4)
 *
 * The genuinely zero-e2e hole: drives an SPA purchase end-to-end through
 * the front door and hard-asserts the XP debit.
 *
 * START-STATE DECISION (design D6 ordered rule, path 1 — recorded per the
 * task-1.4 baseline): the pilot creation wizard at /gameplay/pilots/create
 * redirects on success to /gameplay/pilots/{id}?creating=1, where the
 * detail page opens `PilotAbilitiesPanel` in creation flow. Fresh creation
 * grants little spendable XP by itself, so the spec creates a Veteran (50 XP)
 * and takes a FLAW through the same picker UI — `clan_pilot_training`
 * (`xpCost: -15`, `unofficialSPAs.ts`) — which GRANTS 15 XP front-door
 * (`PilotAbilitiesPanel` flaw-grant path), then buys `maneuvering_ace`
 * (`xpCost: 20`, `pilotingSPAs.ts`). No store writes anywhere — every state
 * change flows through the rendered picker (the D6 ban on faking XP via store
 * injection).
 *
 * PACK UPGRADE VERDICT (W6 task 7.2, 2026-08-21): the W4 experience pack
 * (pilot-xp-progression@xp-surface-viewed) does NOT hold spendable XP --
 * every pilot in experience-pilot.campaign.json carries xp: 0, below the
 * cheapest SPA cost. Per design D6 path 3, the pack start-state
 * upgrade is rejected and this front-door path stands.
 *
 * Hard invariants:
 *   - the flaw grants exactly 15 XP (pilot store read)
 *   - `owned-spa-maneuvering_ace` renders after the purchase
 *   - the pilot's XP decremented by exactly the ability's cost (20) — the
 *     same math `spaAcquisition.test.ts` proves headlessly
 *   - owned SPAs remain visible with a disabled "Already owned" action
 */

import { test, expect } from '@playwright/test';

import { getStoreState } from './helpers/store';

test.setTimeout(120_000);

/** Catalog constants asserted exactly (packages/engine/src/lib/spa/catalog/). */
const FLAW_ID = 'clan_pilot_training';
const FLAW_GRANT = 15;
const SPA_ID = 'maneuvering_ace';
const SPA_COST = 20;

interface IPilotStoreState {
  readonly pilots: ReadonlyArray<{
    readonly id: string;
    readonly career?: { readonly xp: number };
    readonly abilities?: ReadonlyArray<{ readonly abilityId: string }>;
  }>;
}

/** Read one pilot's XP from the exposed pilot store. */
async function readPilotXp(
  page: import('@playwright/test').Page,
  pilotId: string,
): Promise<number> {
  const state = await getStoreState<IPilotStoreState>(page, 'pilot');
  const pilot = state.pilots.find((entry) => entry.id === pilotId);
  expect(pilot, `pilot ${pilotId} SHALL be in the pilot store`).toBeDefined();
  return pilot!.career?.xp ?? 0;
}

test.describe(
  'W6 — XP / ability purchase subsystem',
  { tag: ['@subsystem:experience'] },
  () => {
    test('front-door SPA purchase debits pilot XP by exactly the cost', async ({
      page,
    }) => {
      // ------------------------------------------------------------------
      // Establish the pilot through the front door (creation wizard).
      // ------------------------------------------------------------------
      await page.goto('/gameplay/pilots/create');
      await expect(
        page.getByRole('heading', { name: 'Choose Creation Mode' }),
      ).toBeVisible({ timeout: 20_000 });
      await page.getByRole('button', { name: /Template/ }).click();
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(
        page.getByRole('heading', { name: 'Pilot Identity' }),
      ).toBeVisible({ timeout: 10_000 });
      await page
        .getByPlaceholder('Enter pilot name')
        .fill('Subsystem XP Pilot');
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(
        page.getByRole('heading', { name: 'Select Experience Level' }),
      ).toBeVisible({ timeout: 10_000 });
      await page.getByRole('button', { name: /Veteran/ }).click();
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByRole('button', { name: 'Create Pilot' }).click();
      // The negative lookahead excludes the wizard's own /create route —
      // the plain [^/?#]+ pattern matches it and resolves before redirect.
      await page.waitForURL(/\/gameplay\/pilots\/(?!create)[^/?#]+/, {
        timeout: 30_000,
      });
      const pilotId = new URL(page.url()).pathname.split('/').pop()!;

      // The abilities panel opens in creation flow on the detail page.
      const addAbility = page.getByTestId('add-ability-btn');
      await expect(
        addAbility,
        'the abilities panel SHALL be reachable front-door',
      ).toBeVisible({ timeout: 20_000 });

      // ------------------------------------------------------------------
      // Front-door XP grant: take a flaw through the picker.
      // ------------------------------------------------------------------
      const xpAtCreation = await readPilotXp(page, pilotId);

      await addAbility.click();
      await expect(page.getByTestId('spa-picker')).toBeVisible({
        timeout: 10_000,
      });
      await page
        .getByTestId(`spa-item-${FLAW_ID}`)
        .getByRole('button', { name: 'Select' })
        .click();
      await expect(
        page.getByTestId(`owned-spa-${FLAW_ID}`),
        'the flaw SHALL land on the owned list',
      ).toBeVisible({ timeout: 10_000 });

      const xpAfterFlaw = await readPilotXp(page, pilotId);
      expect(
        xpAfterFlaw - xpAtCreation,
        'the flaw SHALL grant exactly its |xpCost|',
      ).toBe(FLAW_GRANT);
      expect(
        xpAfterFlaw,
        'the pilot SHALL now afford the SPA',
      ).toBeGreaterThanOrEqual(SPA_COST);

      // ------------------------------------------------------------------
      // The purchase under test.
      // ------------------------------------------------------------------
      await addAbility.click();
      await expect(page.getByTestId('spa-picker')).toBeVisible({
        timeout: 10_000,
      });
      await page
        .getByTestId(`spa-item-${SPA_ID}`)
        .getByRole('button', { name: 'Select' })
        .click();
      await expect(
        page.getByTestId(`owned-spa-${SPA_ID}`),
        'the purchased SPA SHALL render on the owned list',
      ).toBeVisible({ timeout: 10_000 });

      const xpAfterPurchase = await readPilotXp(page, pilotId);
      expect(
        xpAfterFlaw - xpAfterPurchase,
        'XP SHALL decrement by exactly the ability cost',
      ).toBe(SPA_COST);

      // ------------------------------------------------------------------
      // Owned rows stay visible, but cannot be selected or purchased again.
      // ------------------------------------------------------------------
      await addAbility.click();
      await expect(page.getByTestId('spa-picker')).toBeVisible({
        timeout: 10_000,
      });
      const ownedRow = page.getByTestId(`spa-item-${SPA_ID}`);
      await expect(ownedRow).toBeVisible();
      const ownedAction = ownedRow.getByRole('button', {
        name: 'Already owned',
      });
      await expect(ownedAction).toBeVisible();
      await expect(ownedAction).toBeDisabled();
      await expect(
        ownedRow.locator('button:enabled'),
        'an owned SPA SHALL NOT offer an enabled select or purchase action',
      ).toHaveCount(0);
    });
  },
);
