/**
 * S1b matrix row E: the REAL service worker must not hand a campaign body
 * fetched for a newer reader level to a client that did not ask for it.
 *
 * One worker controls every tab, so old and new bundles share its caches. The
 * worker used to store every ok same-origin GET and replay it offline, and the
 * server's `Vary: X-MekStation-Lifecycle-Rules` on `GET /api/campaigns/[id]`
 * was the only thing keying that copy by reader level. API GETs are now
 * network-only in the worker. Firefox can also replay an HTTP cache entry
 * offline without checking Vary. The server must send no-store so neither
 * reader can receive that copy. The production worker controls the page.
 *
 *   1. a campaign row holding a version 2 contract is stored (header 2);
 *   2. the page, under the worker, fetches it with header 2;
 *   3. offline, neither a HEADER-LESS fetch (an older bundle) nor the header-2
 *      fetch gets that body, and no cache holds the campaign URL;
 *   4. online, a header-less fetch is refused 426, never served the body.
 *
 * Mutant: send `/api/` GETs to `networkFirst` again in
 * `public/service-worker.js`; step 3 must then fail.
 *
 * Runs with the other campaign specs against an E2E-mode production build
 * (S1b land run: 20/20 in its group on 3e71f9e3a).
 *
 * @tags @campaign @strict
 */

import { expect, test, type Page } from '@playwright/test';

import { storedContractRulesV2 } from './fixtures/lifecycleContract';

const HEADER = 'X-MekStation-Lifecycle-Rules';

test.describe.configure({ timeout: 150_000 });

type CampaignStoreWindow = {
  __ZUSTAND_STORES__?: {
    campaign?: {
      getState: () => {
        createCampaign: (
          name: string,
          factionId: string,
          options?: { startingFunds?: number },
        ) => string;
      };
    };
    campaignPersistence?: {
      getState: () => {
        legacyUnadopted: boolean;
        adoptLegacyCampaign: () => Promise<boolean>;
      };
    };
  };
};

interface CampaignRecord {
  readonly version: number;
  readonly body: { readonly missions: readonly (readonly unknown[])[] };
  readonly [key: string]: unknown;
}

/** Create and adopt a campaign so the server holds its row. */
async function seedSavedCampaign(page: Page): Promise<string> {
  await page.goto('/gameplay/campaigns');
  await page.waitForFunction(
    () => Boolean((window as CampaignStoreWindow).__ZUSTAND_STORES__?.campaign),
    undefined,
    { timeout: 20_000 },
  );
  const campaignId = await page.evaluate((name: string) => {
    const store = (window as CampaignStoreWindow).__ZUSTAND_STORES__?.campaign;
    if (!store) throw new Error('campaign store is not exposed');
    return store.getState().createCampaign(name, 'mercenary');
  }, `Lifecycle SW Vary ${Date.now()}`);
  await page.goto(`/gameplay/campaigns/${campaignId}`);
  await expect(page.getByTestId('campaign-save-status-card')).toBeVisible({
    timeout: 20_000,
  });
  await expect
    .poll(
      async () => {
        await page.evaluate(async () => {
          const store = (window as CampaignStoreWindow).__ZUSTAND_STORES__
            ?.campaignPersistence;
          if (store?.getState().legacyUnadopted) {
            await store.getState().adoptLegacyCampaign();
          }
        });
        return (
          await page.request.get(`/api/campaigns/${campaignId}`)
        ).status();
      },
      { timeout: 30_000 },
    )
    .toBe(200);
  return campaignId;
}

test('the worker never replays a level 2 campaign body to a header-less request @campaign', async ({
  page,
  context,
  request,
}) => {
  const campaignId = await seedSavedCampaign(page);
  const url = `/api/campaigns/${campaignId}`;

  // 1. Store a version 2 contract. A reader declaring level 2 may write it.
  const stored = (await (
    await request.get(url, { headers: { [HEADER]: '1' } })
  ).json()) as CampaignRecord;
  const contract = storedContractRulesV2();
  const envelope = {
    ...stored,
    version: stored.version + 1,
    body: {
      ...stored.body,
      missions: [...stored.body.missions, [String(contract.id), contract]],
    },
  };
  const put = await request.put(url, {
    headers: { [HEADER]: '2' },
    data: { envelope, baseVersion: stored.version },
  });
  expect(put.status()).toBe(200);

  // Online: a header-less reader is refused, never served the body.
  const refused = await request.get(url);
  expect(refused.status()).toBe(426);
  expect(await refused.text()).not.toContain('lifecycleRulesVersion');

  // 2. The page, controlled by the real worker, fetches with header 2.
  await page.goto('/');
  await page.waitForFunction(
    async () => {
      const registration = await navigator.serviceWorker?.ready;
      return Boolean(registration && navigator.serviceWorker.controller);
    },
    undefined,
    { timeout: 30_000 },
  );
  const online = await page.evaluate(
    async ({ target, header }) => {
      const res = await fetch(target, { headers: { [header]: '2' } });
      return { status: res.status, text: await res.text() };
    },
    { target: url, header: HEADER },
  );
  expect(online.status).toBe(200);
  expect(online.text).toContain('lifecycleRulesVersion');

  // 3. Offline: no reader level gets the body back from a worker cache.
  await context.setOffline(true);
  try {
    const offline = await page.evaluate(
      async ({ target, header }) => {
        const attempt = async (headers: Record<string, string>) => {
          try {
            const res = await fetch(target, { headers });
            return { served: true, text: await res.text() };
          } catch {
            return { served: false, text: '' };
          }
        };
        return {
          olderBundle: await attempt({}),
          sameLevel: await attempt({ [header]: '2' }),
          cached: Boolean(await caches.match(target, { ignoreVary: true })),
        };
      },
      { target: url, header: HEADER },
    );
    expect(offline.olderBundle.text).not.toContain('lifecycleRulesVersion');
    expect(offline.sameLevel).toEqual({ served: false, text: '' });
    expect(offline.cached).toBe(false);
  } finally {
    await context.setOffline(false);
  }
});
