/** @spec openspec/specs/multi-unit-tabs/spec.md */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const RUN_ID_HEADER = 'x-playwright-e2e-run-id';
const MECH_TAB = 'Atlas AS7-D';
const VEHICLE_TAB = /^Manticore Heavy Tank/;
const IMPORTED_NAME = 'Vault Manticore';

test.use({ serviceWorkers: 'block' });
// Unlock, two library loads, tab switches, a signed bundle and an import.
test.setTimeout(150_000);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(Navigator.prototype, 'serviceWorker'),
  );
});

async function loadFromLibrary(
  page: Page,
  chassis: string,
  model: string,
): Promise<void> {
  await page
    .getByRole('button', { name: /^(Load from Library|Add Unit \(Ctrl\+O\))$/ })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
  await expect(dialog.getByText('Loading units...')).toBeHidden({
    timeout: 60_000,
  });
  await dialog
    .getByPlaceholder('Search by chassis or variant...')
    .fill(`${chassis} ${model}`.trim());
  const cell = (n: number, text: string) =>
    page.locator(`td:nth-child(${n})`, {
      hasText: new RegExp(`^\\s*${text}\\s*$`),
    });
  const row = dialog
    .getByRole('row')
    .filter({ has: cell(1, chassis) })
    .filter({ has: cell(2, model) });
  await expect(row).toHaveCount(1);
  await row.click();
  await dialog.getByRole('button', { name: 'Load Unit', exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** The unit tab in the customizer tab bar (the editors' sub-tabs are separate). */
function unitTab(page: Page, name: string | RegExp) {
  return page.getByRole('tab', { name, exact: typeof name === 'string' });
}

async function exportItem(page: Page) {
  await page.getByRole('button', { name: 'Unit Actions', exact: true }).click();
  return page.getByRole('button', { name: 'Export Active Unit', exact: true });
}

async function closeUnitActions(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('button', { name: 'Export Active Unit', exact: true }),
  ).toBeHidden();
}

async function verifyVehicleExport(
  page: Page,
  action: Locator,
  password: string,
  id: string,
  name: string | RegExp,
) {
  await expect(action).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Duplicate Active Unit' }),
  ).toHaveCount(0);
  await action.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Enter your vault password').fill(password);
  const response = page.waitForResponse(
    (res) =>
      res.url().endsWith('/api/vault/sign') &&
      res.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const signed = await response;
  expect(signed.status()).toBe(200);
  const { bundle } = await signed.json();
  const items = JSON.parse(bundle.payload);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ id, data: { id, unitType: 'Vehicle' } });
  expect(items[0].name).toMatch(name);
  expect(items[0].data.name).toBe(items[0].name);
  await expect(
    dialog.getByRole('heading', { name: 'Export Complete' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
}

function activeUnitId(page: Page): string {
  const match = /\/customizer\/([0-9a-f-]{36})/.exec(page.url());
  if (!match) throw new Error(`No unit id in ${page.url()}`);
  return match[1];
}

test('vehicle tabs never carry a mech store, and vault import opens a vehicle in the vehicle editor @customizer', async ({
  page,
  request,
}, testInfo) => {
  const runId = process.env.PLAYWRIGHT_E2E_RUN_ID;
  if (!runId) {
    throw new Error('PLAYWRIGHT_E2E_RUN_ID is required for vault E2E setup');
  }

  const priorActive = await request.get('/api/e2e/vault-identity', {
    headers: { [RUN_ID_HEADER]: runId },
  });
  expect(priorActive.status(), await priorActive.text()).toBe(200);
  const priorActiveId = (
    (await priorActive.json()) as { activeId: string | null }
  ).activeId;

  const password = `W2224Import-${runId.slice(-8)}!`;
  const seededResponse = await request.post('/api/e2e/vault-identity', {
    headers: { [RUN_ID_HEADER]: runId },
    data: { displayName: 'W2224 Import Commander', password, runId },
  });
  expect(seededResponse.status(), await seededResponse.text()).toBe(201);
  const seeded = (await seededResponse.json()) as { id: string };

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/settings#vault');
    await page.getByPlaceholder('Enter your vault password').fill(password);
    await page
      .getByRole('button', { name: 'Unlock Vault', exact: true })
      .click();
    await expect(
      page.getByText('Vault Unlocked', { exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Tools', exact: true }).hover();
    await page
      .getByRole('menuitem', { name: 'Customizer', exact: true })
      .click();
    await page.waitForURL(/\/customizer/);

    // A mech tab and a vehicle tab, then switch away and back through the
    // tab bar: each switch goes through the router into selectTab.
    await loadFromLibrary(page, 'Atlas', 'AS7-D');
    await loadFromLibrary(page, 'Manticore Heavy Tank', '');
    await expect(unitTab(page, VEHICLE_TAB)).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const vehicleId = activeUnitId(page);
    await unitTab(page, MECH_TAB).click();
    await expect(page.getByTestId('customizer-workbench')).toBeVisible();
    await expect(await exportItem(page)).toBeEnabled();
    await closeUnitActions(page);

    await unitTab(page, VEHICLE_TAB).click();
    await expect(unitTab(page, VEHICLE_TAB)).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('vehicle-customizer')).toBeVisible();
    const vehicleExport = await exportItem(page);
    await page.screenshot({
      path: testInfo.outputPath('vehicle-tab-export.png'),
    });
    await verifyVehicleExport(
      page,
      vehicleExport,
      password,
      vehicleId,
      VEHICLE_TAB,
    );

    // A vault bundle carrying that vehicle's editor state, signed by the
    // seeded identity exactly as the export dialog signs one.
    const saved = await page.evaluate(
      (id) => localStorage.getItem(`megamek-vehicle-${id}`),
      vehicleId,
    );
    expect(saved).not.toBeNull();
    const vehicleState = (JSON.parse(saved!) as { state: { unitType: string } })
      .state;
    expect(vehicleState.unitType).toBe('Vehicle');
    const signResponse = await request.post('/api/vault/sign', {
      data: {
        password,
        contentType: 'unit',
        items: [
          {
            // A new bundle item id: an id that matches an open tab is a conflict.
            id: randomUUID(),
            name: IMPORTED_NAME,
            chassis: IMPORTED_NAME,
            model: '',
            data: { ...vehicleState, name: IMPORTED_NAME },
          },
        ],
      },
    });
    expect(signResponse.status(), await signResponse.text()).toBe(200);
    const { bundle } = (await signResponse.json()) as { bundle: unknown };

    await page
      .getByRole('button', { name: 'Unit Actions', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Import from Bundle', exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Import Bundle', exact: true }),
    ).toBeVisible();
    await page
      .locator('input[type="file"][accept=".mekbundle,.json"]')
      .setInputFiles({
        name: 'vault-manticore.mekbundle',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(bundle)),
      });
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Import Bundle', exact: true }),
    ).toBeHidden();

    // The imported vehicle opens in the vehicle editor with no mech store.
    // Import adds the tab without navigating to it, so open it from the bar.
    await unitTab(page, IMPORTED_NAME).click();
    await expect(unitTab(page, IMPORTED_NAME)).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('vehicle-customizer')).toBeVisible();
    await expect(page.getByTestId('customizer-workbench')).toHaveCount(0);
    const importedId = activeUnitId(page);
    expect(importedId).not.toBe(vehicleId);
    expect(
      await page.evaluate(
        (id) => ({
          vehicle: localStorage.getItem(`megamek-vehicle-${id}`) !== null,
          mech: localStorage.getItem(`megamek-unit-${id}`) !== null,
        }),
        importedId,
      ),
    ).toEqual({ vehicle: true, mech: false });
    const importedExport = await exportItem(page);
    await page.screenshot({
      path: testInfo.outputPath('imported-vehicle-export.png'),
    });
    await verifyVehicleExport(
      page,
      importedExport,
      password,
      importedId,
      IMPORTED_NAME,
    );
  } finally {
    const cleanup = await request.delete('/api/e2e/vault-identity', {
      headers: { [RUN_ID_HEADER]: runId },
      data: {
        ids: [seeded.id],
        runId,
        ...(priorActiveId === null ? {} : { restoreActiveId: priorActiveId }),
      },
    });
    expect(cleanup.status(), await cleanup.text()).toBe(200);
  }
});
