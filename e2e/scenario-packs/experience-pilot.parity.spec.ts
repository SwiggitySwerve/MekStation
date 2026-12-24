/**
 * experience-pilot parity spec (task 3.3) — loads the experience pilot
 * pack (genesis: `pilot-xp-progression@xp-surface-viewed`, `holdSafe:
 * true`) via `loadCampaignPack` and hard-asserts the SAME invariants
 * `e2e/flow-audits.spec.ts`'s own `xp-surface-viewed` checkpoint asserts —
 * the selected "Career History" tab and its timeline's refresh button — on
 * the front-door-created standalone pilot (design R10; see
 * `scenarioPackLoading.ts`'s header comment for the full mechanism).
 * Blocking `expect`s only — no capture-tolerant findings, no `@smoke` tag
 * (spec: Parity Binding).
 */

import { expect, test } from '@playwright/test';

import { loadCampaignPack } from '../helpers/scenarioPackLoading';

test.describe(
  'scenario pack parity: experience-pilot',
  { tag: ['@subsystem:experience'] },
  () => {
    test('the front-door-created pilot renders its career/XP surface', async ({
      page,
    }, testInfo) => {
      const { pilotId } = await loadCampaignPack(page, 'experience-pilot', {
        workerIndex: testInfo.workerIndex,
      });

      expect(
        pilotId,
        'loadCampaignPack must front-door-create the standalone pilot (design R10)',
      ).toBeTruthy();

      // The loader's own goto already landed on `/gameplay/pilots/{pilotId}?tab=career`.
      await expect(
        page.getByRole('tab', { name: 'Career History', selected: true }),
      ).toBeVisible({
        timeout: 20_000,
      });
      await expect(
        page.getByRole('button', { name: 'Refresh timeline' }),
      ).toBeVisible({
        timeout: 20_000,
      });
    });
  },
);
