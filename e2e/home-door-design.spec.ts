/**
 * A design handed over with a link: the host shares it on its page, a friend's
 * browser downloads the file from this computer's home network address, and
 * the link ends when the host stops sharing.
 */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

import { picture } from './helpers/homeDoor';

const archer = JSON.parse(
  readFileSync(
    'public/data/units/battlemechs/1-age-of-war/standard/Archer ARC-2R.json',
    'utf8',
  ),
) as { chassis: string; model: string };

test('a friend downloads a design from a link', async ({
  page,
  browser,
  request,
}, info) => {
  test.setTimeout(120_000);
  const created = await request.post('/api/units/custom', {
    data: {
      chassis: archer.chassis,
      variant: 'ARC-HOME',
      data: { ...archer, model: 'ARC-HOME' },
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { data } = (await created.json()) as { data: { id: string } };

  await page.goto(`/units/${data.id}`);
  const state = page.waitForResponse('**/api/multiplayer/home-door');
  await page.getByRole('button', { name: 'Share With a Link' }).click();
  await state;
  const dialog = page.getByRole('dialog');
  const share = dialog.getByRole('button', { name: 'Share Design' });
  const network = dialog.getByLabel('Network');
  const none = dialog.getByText('no home network');
  await expect(async () => {
    const known =
      (await share.isEnabled()) ||
      (await network.isVisible()) ||
      (await none.isVisible());
    expect(known).toBe(true);
  }).toPass({ timeout: 10_000 });
  if (await network.isVisible()) await network.selectOption({ index: 1 });
  test.skip(await share.isDisabled(), 'This computer has no home network.');
  await picture(page, info, 'design-share');
  await share.click();
  const link = dialog.getByTestId('shared-design-link');
  const anyway = dialog.getByRole('button', { name: 'Share Anyway' });
  await expect(link.or(anyway)).toBeVisible();
  if (await anyway.isVisible()) {
    await picture(page, info, 'design-caveats');
    await anyway.click();
  }
  await expect(link).toHaveText(/^http:\/\/[\d.]+:\d+\/design\/[\w-]{43}$/);
  await picture(page, info, 'design-shared');
  const url = (await link.textContent()) ?? '';

  const friend = await (await browser.newContext()).newPage();
  await friend.goto(url);
  await expect(friend.getByRole('heading')).toContainText('ARC-HOME');
  await picture(friend, info, 'design-friend');
  const downloading = friend.waitForEvent('download');
  await friend.getByRole('button', { name: 'Download Design' }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toMatch(/ARC-HOME\.mtf$/);
  expect(readFileSync(await file.path(), 'utf8')).toContain('model:ARC-HOME');

  await dialog.getByRole('button', { name: 'Stop Sharing' }).click();
  await expect(share).toBeVisible();
  expect((await friend.goto(url).catch(() => null))?.ok() ?? false).toBe(false);
});
