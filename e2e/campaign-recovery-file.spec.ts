/**
 * A new solo campaign saves a recovery file. A browser that has lost its data
 * opens the campaign again with it; another campaign's file does not.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

import { button, createCompany } from './helpers/soloCampaign';

async function picture(page: Page, name: string, control: string) {
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await button(page, control).evaluate((node) =>
      node.scrollIntoView({ block: 'center' }),
    );
    await page.screenshot({
      path: test.info().outputPath(`${name}-${width}.png`),
      animations: 'disabled',
    });
  }
}

test('the file of a new campaign opens it again after the browser lost its data @campaign', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const saving = page.waitForEvent('download');
  const desk = await createCompany(page);
  const saved = await saving;
  expect(saved.suggestedFilename()).toMatch(/-recovery\.json$/);
  const content = await readFile(await saved.path(), 'utf8');

  // The owner can save the same file again later.
  const again = page.waitForEvent('download');
  await button(page, 'Save Recovery File').click();
  expect(await readFile(await (await again).path(), 'utf8')).toBe(content);
  await picture(page, 'owner', 'Save Recovery File');

  const fresh = await browser.newContext({
    baseURL: new URL(page.url()).origin,
  });
  try {
    const lost = await fresh.newPage();
    await lost.goto(`/gameplay/campaigns/${desk.campaignId}/operations`);
    await expect(button(lost, 'Open Recovery File')).toBeVisible();
    await expect(lost.getByText(desk.name)).toHaveCount(0);
    await picture(lost, 'signed-out', 'Open Recovery File');

    const open = async (text: string) => {
      const chooser = lost.waitForEvent('filechooser');
      await button(lost, 'Open Recovery File').click();
      await (
        await chooser
      ).setFiles({
        name: 'recovery.json',
        mimeType: 'application/json',
        buffer: Buffer.from(text),
      });
    };
    const file = JSON.parse(content);
    await open(JSON.stringify({ ...file, signIn: 'a'.repeat(64) }));
    await expect(
      lost.getByText('This recovery file does not open the campaign', {
        exact: false,
      }),
    ).toBeVisible();
    await picture(lost, 'refused', 'Open Recovery File');

    await open(content);
    await expect(lost.getByTestId('page-title')).toHaveText(desk.name);
    await lost.reload();
    await expect(lost.getByTestId('page-title')).toHaveText(desk.name);
  } finally {
    await fresh.close();
  }
});
