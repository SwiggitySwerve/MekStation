import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';

import fixtures from './fixtures/unit-library-import.pinned.json';

// The tests share one library and import the same pinned unit, so side by
// side one of them would be told that the name is taken.
test.describe.configure({ mode: 'default' });

test('retains unsupported-family, malformed-source and server diagnostics with recovery @customizer', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  await page.goto('/units');
  await page.getByRole('button', { name: 'Import Unit', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import Unit', exact: true });
  // Handheld weapons can be looked up in the catalog, never imported.
  await dialog.getByLabel('Unit File', { exact: true }).setInputFiles({
    name: 'unsupported.blk',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      '<UnitType>\nHandheldWeapon\n</UnitType>\n<Name>\nLight Laser Weapon\n</Name>\n<year>\n3055\n</year>\n<type>\nIS Level 4\n</type>\n<tonnage>\n6.0\n</tonnage>\n',
    ),
  });
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'handheld weapons are for look-up only',
  );
  await dialog.getByRole('button', { name: 'Choose Another File' }).click();
  await dialog.getByLabel('Unit File', { exact: true }).setInputFiles({
    name: 'malformed.mtf',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a unit'),
  });
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    /pars|missing|invalid/i,
  );
  await dialog.getByRole('button', { name: 'Choose Another File' }).click();
  await dialog.getByLabel('Unit File', { exact: true }).setInputFiles({
    name: 'recovery.mtf',
    mimeType: 'text/plain',
    buffer: Buffer.from(fixtures.rows[0].base64, 'base64'),
  });
  await page.route(
    '**/api/units/import',
    (route) =>
      route.fulfill({
        status: 500,
        json: { error: 'Server unavailable for recovery test' },
      }),
    { times: 1 },
  );
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText(
    'Server unavailable for recovery test',
  );
  const response = page.waitForResponse(
    (res) => res.url().endsWith('/api/units/import') && res.status() === 201,
  );
  await dialog.getByRole('button', { name: 'Try Again', exact: true }).click();
  const body = await (await response).json();
  try {
    await expect(dialog.getByRole('status')).toContainText('Imported');
  } finally {
    await request.delete(`/api/units/custom/${body.data.unitId}`);
  }
});

test('imports pinned MTF and vehicle BLK into the library and reopens after reload @customizer', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(180_000);
  const ids: string[] = [];
  let importPosts = 0;
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      request.url().endsWith('/api/units/import')
    )
      importPosts += 1;
  });
  try {
    await page.goto('/units');
    for (const source of fixtures.rows) {
      const buffer = Buffer.from(source.base64, 'base64');
      expect(createHash('sha256').update(buffer).digest('hex')).toBe(
        source.sha256,
      );
      const trigger = page.getByRole('button', {
        name: 'Import Unit',
        exact: true,
      });
      await trigger.click();
      const dialog = page.getByRole('dialog', {
        name: 'Import Unit',
        exact: true,
      });
      const close = dialog.getByRole('button', { name: 'Close dialog' });
      await close.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(
        dialog.getByRole('button', { name: 'Cancel', exact: true }),
      ).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(close).toBeFocused();
      await dialog.getByLabel('Unit File', { exact: true }).setInputFiles({
        name: source.path.split('/').pop()!,
        mimeType: 'text/plain',
        buffer,
      });
      const response = page.waitForResponse(
        (res) =>
          res.url().endsWith('/api/units/import') &&
          res.request().method() === 'POST',
      );
      await dialog
        .getByRole('button', { name: 'Import', exact: true })
        .dblclick();
      const imported = await response;
      expect(imported.status()).toBe(201);
      const body = await imported.json();
      ids.push(body.data.unitId);
      await expect(dialog.getByRole('status')).toContainText('Imported');
      await page.keyboard.press('Enter');
      expect(importPosts).toBe(ids.length);
      await dialog.screenshot({
        path: testInfo.outputPath(`imported-${ids.length}.png`),
      });
      await dialog.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(trigger).toBeFocused();
      const detail = await request.get(`/api/units/custom/${body.data.unitId}`);
      const record = await detail.json();
      await expect(
        page.getByRole('row', { name: new RegExp(record.chassis) }),
      ).toContainText(record.variant);
    }
    await page.reload();
    await expect(
      page.getByRole('row', { name: /Locust.*LCT-1V/ }),
    ).toBeVisible();
    await expect(
      page.getByRole('row', { name: /Scorpion Light Tank/ }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Create Unit' }).first().click();
    await expect(page).toHaveURL(/\/customizer(?:\/|\?|$)/, {
      timeout: 60_000,
    });
    await page
      .getByRole('button', { name: 'Load from Library', exact: true })
      .click();
    const library = page.getByRole('dialog', { name: 'Add Unit', exact: true });
    await library.getByLabel('Unit source').selectOption('custom');
    await library
      .getByPlaceholder('Search by chassis or variant...')
      .fill('Locust');
    await library.getByRole('row', { name: /Locust.*LCT-1V/ }).click();
    await library
      .getByRole('button', { name: 'Load Unit', exact: true })
      .click();
    await expect(library).toBeHidden();
    await expect(
      page.getByRole('tab', { name: 'Locust LCT-1V', exact: true }),
    ).toHaveAttribute('aria-selected', 'true');
    const readImportedEditor = () =>
      page.evaluate(() => {
        const id = location.pathname.split('/')[2];
        const data = localStorage.getItem(`megamek-unit-${id}`);
        return data ? JSON.parse(data).state : null;
      });
    await expect.poll(readImportedEditor).toMatchObject({
      chassis: 'Locust',
      model: 'LCT-1V',
      tonnage: 20,
      librarySave: { id: ids[0] },
    });
    await page.reload();
    await expect(
      page.getByRole('tab', { name: 'Locust LCT-1V', exact: true }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect.poll(readImportedEditor).toMatchObject({
      chassis: 'Locust',
      model: 'LCT-1V',
      tonnage: 20,
      librarySave: { id: ids[0] },
    });
    await page.screenshot({
      path: testInfo.outputPath('imported-customizer-reloaded.png'),
    });
  } finally {
    for (const id of ids) await request.delete(`/api/units/custom/${id}`);
  }
});

test('imports a pinned battle armor BLK and opens it in the editor with its manipulators @customizer', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(180_000);
  const source = fixtures.battleArmor;
  const buffer = Buffer.from(source.base64, 'base64');
  expect(createHash('sha256').update(buffer).digest('hex')).toBe(source.sha256);
  let id: string | undefined;
  try {
    await page.goto('/units');
    await page
      .getByRole('button', { name: 'Import Unit', exact: true })
      .click();
    const dialog = page.getByRole('dialog', {
      name: 'Import Unit',
      exact: true,
    });
    await dialog.getByLabel('Unit File', { exact: true }).setInputFiles({
      name: source.path.split('/').pop()!,
      mimeType: 'text/plain',
      buffer,
    });
    const response = page.waitForResponse(
      (res) =>
        res.url().endsWith('/api/units/import') &&
        res.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Import', exact: true }).click();
    const imported = await response;
    expect(imported.status()).toBe(201);
    id = (await imported.json()).data.unitId;
    await expect(dialog.getByRole('status')).toContainText('Imported');
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();

    await page.getByRole('link', { name: 'Create Unit' }).first().click();
    await expect(page).toHaveURL(/\/customizer(?:\/|\?|$)/, {
      timeout: 60_000,
    });
    await page
      .getByRole('button', { name: 'Load from Library', exact: true })
      .click();
    const library = page.getByRole('dialog', { name: 'Add Unit', exact: true });
    await library.getByLabel('Unit source').selectOption('custom');
    await library
      .getByPlaceholder('Search by chassis or variant...')
      .fill(source.chassis);
    await library
      .getByRole('row', { name: new RegExp(source.chassis) })
      .click();
    await library
      .getByRole('button', { name: 'Load Unit', exact: true })
      .click();
    await expect(library).toBeHidden();
    const shell = page.getByTestId('battlearmor-customizer');
    await expect(shell).toBeVisible();
    await shell.getByRole('tab', { name: 'Manipulators', exact: true }).click();
    // Pinned Java: left BAHeavyBattleClaw (after a searchlight), right BABasicManipulator.
    const manipulator = (label: string) =>
      shell.locator(`div:has(> label:text-is("${label}")) > select`);
    await expect(manipulator('Left Manipulator')).toHaveValue('Heavy Battle');
    await expect(manipulator('Right Manipulator')).toHaveValue('Basic');
    await page.screenshot({
      path: testInfo.outputPath('imported-battle-armor-manipulators.png'),
    });
  } finally {
    if (id) await request.delete(`/api/units/custom/${id}`);
  }
});
