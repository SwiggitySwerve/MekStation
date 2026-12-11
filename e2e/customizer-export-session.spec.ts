import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const RUN_ID_HEADER = 'x-playwright-e2e-run-id';

test.use({ serviceWorkers: 'block' });
// Unlock, two library loads, a signed export and a history navigation in one flow.
test.setTimeout(120_000);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(Navigator.prototype, 'serviceWorker'),
  );
});

async function loadMechFromLibrary(
  page: Page,
  chassis: string,
  variant: string,
  initial: boolean,
): Promise<void> {
  if (initial) {
    await page.getByRole('button', { name: 'Load from Library' }).click();
  } else {
    await page.getByRole('button', { name: 'Add Unit (Ctrl+O)' }).click();
  }
  const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
  await dialog
    .getByPlaceholder('Search by chassis or variant...')
    .fill(`${chassis} ${variant}`);
  await dialog.getByText(variant, { exact: true }).click();
  await dialog.getByRole('button', { name: 'Load Unit', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('tab', { name: `${chassis} ${variant}`, exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
}

async function openExportDialog(page: Page) {
  await page.getByRole('button', { name: 'Unit Actions', exact: true }).click();
  await page
    .getByRole('button', { name: 'Export Active Unit', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test('customizer export captures post-activation edits and resets dialog state across tabs @customizer', async ({
  page,
  request,
}) => {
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

  const password = `A93Export-${runId.slice(-8)}!`;
  const seededResponse = await request.post('/api/e2e/vault-identity', {
    headers: { [RUN_ID_HEADER]: runId },
    data: {
      displayName: 'A93 Export Commander',
      password,
      runId,
    },
  });
  expect(seededResponse.status(), await seededResponse.text()).toBe(201);
  const seeded = (await seededResponse.json()) as { id: string };

  try {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Unlock the seeded vault identity in the client store, then navigate to
    // /customizer via SPA routing so the unlocked identity stays in memory.
    await page.goto('/settings#vault');
    await page.getByPlaceholder('Enter your vault password').fill(password);
    await page
      .getByRole('button', { name: 'Unlock Vault', exact: true })
      .click();
    await expect(page.getByText('Vault Unlocked', { exact: true })).toBeVisible(
      { timeout: 15_000 },
    );

    await page.getByRole('button', { name: 'Tools', exact: true }).hover();
    await page
      .getByRole('menuitem', { name: 'Customizer', exact: true })
      .click();
    await page.waitForURL(/\/customizer/);

    // Load Atlas AS7-D, then edit its model after the tab is already active.
    await loadMechFromLibrary(page, 'Atlas', 'AS7-D', true);
    await page.getByRole('tab', { name: 'Overview', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Model', exact: true })
      .fill('AS7-A93');
    await expect(
      page.getByRole('tab', { name: 'Atlas AS7-A93', exact: true }),
    ).toHaveAttribute('aria-selected', 'true');

    // Export and assert the signed bundle payload contains the post-activation edit.
    const exportDialogA = await openExportDialog(page);
    await exportDialogA
      .getByPlaceholder('Add a description for this export...')
      .fill('Atlas A93 export note');
    await exportDialogA
      .getByPlaceholder('Enter your vault password')
      .fill(password);

    const signResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/vault/sign') &&
        res.request().method() === 'POST',
    );
    await exportDialogA
      .getByRole('button', { name: 'Export', exact: true })
      .click();
    const signResponse = await signResponsePromise;
    expect(signResponse.status()).toBe(200);
    const signed = (await signResponse.json()) as {
      success: boolean;
      bundle: {
        metadata: { description?: string };
        payload: string;
      };
    };
    expect(signed.success).toBe(true);
    expect(signed.bundle.metadata.description).toBe('Atlas A93 export note');
    const items = JSON.parse(signed.bundle.payload) as Array<{
      name: string;
      model: string;
      data: { name: string; model: string };
    }>;
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe('Atlas AS7-A93');
    expect(items[0].model).toBe('AS7-A93');
    expect(items[0].data.name).toBe('Atlas AS7-A93');
    expect(items[0].data.model).toBe('AS7-A93');

    await expect(
      exportDialogA.getByRole('heading', { name: 'Export Complete' }),
    ).toBeVisible();
    await exportDialogA
      .getByRole('button', { name: 'Close', exact: true })
      .click();
    await expect(exportDialogA).toBeHidden();

    // Open a second mech tab: ExportDialog starts clean with no leftover description.
    await loadMechFromLibrary(page, 'Locust', 'LCT-1V', false);
    const exportDialogB = await openExportDialog(page);
    await expect(
      exportDialogB.getByPlaceholder('Add a description for this export...'),
    ).toHaveValue('');
    await expect(
      exportDialogB.getByPlaceholder('Enter your vault password'),
    ).toHaveValue('');

    // Type a description on Locust, then switch back via browser history while open:
    // the dialog closes and reopening on Atlas must not inherit Locust's description.
    await exportDialogB
      .getByPlaceholder('Add a description for this export...')
      .fill('Locust-only draft note');
    await page.goBack();
    await expect(
      page.getByRole('tab', { name: 'Atlas AS7-A93', exact: true }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('dialog')).toBeHidden();

    const reopenedAtlasDialog = await openExportDialog(page);
    await expect(
      reopenedAtlasDialog.getByPlaceholder(
        'Add a description for this export...',
      ),
    ).toHaveValue('');
    await reopenedAtlasDialog
      .getByRole('button', { name: 'Cancel', exact: true })
      .click();
    await expect(reopenedAtlasDialog).toBeHidden();

    // W2.2-vaultsignnav: Forward/Back while a sign is held open must keep the
    // dialog and hand over the signed bundle, with no early success toast.
    let releaseSign: () => void = () => undefined;
    const signGate = new Promise<void>((resolve) => {
      releaseSign = resolve;
    });
    let markSignStarted: () => void = () => undefined;
    const signStarted = new Promise<void>((resolve) => {
      markSignStarted = resolve;
    });
    await page.route('**/api/vault/sign', async (route) => {
      markSignStarted();
      await signGate;
      await route.continue();
    });
    // The first export's success toast must be gone before the held leg.
    await expect(page.getByText('Unit exported successfully')).toHaveCount(0);
    const heldDialog = await openExportDialog(page);
    await heldDialog
      .getByPlaceholder('Enter your vault password')
      .fill(password);
    await heldDialog
      .getByRole('button', { name: 'Export', exact: true })
      .click();
    await signStarted;
    await expect(
      heldDialog.getByRole('button', { name: 'Exporting...', exact: true }),
    ).toBeDisabled();

    await page.goForward();
    await expect(
      page.getByRole('tab', { name: 'Locust LCT-1V', exact: true }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      heldDialog.getByRole('button', { name: 'Exporting...', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Unit exported successfully')).toHaveCount(0);

    const heldSignResponse = page.waitForResponse(
      (res) =>
        res.url().includes('/api/vault/sign') &&
        res.request().method() === 'POST',
    );
    releaseSign();
    expect((await heldSignResponse).status()).toBe(200);
    await expect(
      heldDialog.getByRole('heading', { name: 'Export Complete' }),
    ).toBeVisible();

    // A further Back with the bundle still unclaimed keeps it too.
    await page.goBack();
    await expect(
      page.getByRole('tab', { name: 'Atlas AS7-A93', exact: true }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      heldDialog.getByRole('heading', { name: 'Export Complete' }),
    ).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await heldDialog
      .getByRole('button', { name: 'Download File', exact: true })
      .click();
    const download = await downloadPromise;
    expect(await download.failure()).toBeNull();
    expect(download.suggestedFilename()).toMatch(/[.]mekbundle$/);
    const downloadPath = await download.path();
    const bundle = JSON.parse(await readFile(downloadPath, 'utf8')) as {
      payload: string;
    };
    const heldItems = JSON.parse(bundle.payload) as Array<{ name: string }>;
    expect(heldItems.map((item) => item.name)).toEqual(['Atlas AS7-A93']);

    await heldDialog
      .getByRole('button', { name: 'Close', exact: true })
      .click();
    await expect(heldDialog).toBeHidden();
    await page.unroute('**/api/vault/sign');

    // W2.2-vaultsignpageleave: leaving the customizer mid-sign loses the
    // bundle, so the export must end as cancelled and never as a success.
    // Visit the unit library first so browser Back leaves the customizer.
    await page
      .getByRole('button', { name: 'MekStation menu', exact: true })
      .click();
    await page
      .getByRole('navigation', { name: 'Application navigation' })
      .getByRole('link', { name: 'My Units', exact: true })
      .click();
    await page.waitForURL(/\/units(?:[/?#]|$)/);
    await page.getByRole('button', { name: 'Tools', exact: true }).hover();
    await page
      .getByRole('menuitem', { name: 'Customizer', exact: true })
      .click();
    await page.waitForURL(/\/customizer/);

    let releaseLeftSign: () => void = () => undefined;
    const leftSignGate = new Promise<void>((resolve) => {
      releaseLeftSign = resolve;
    });
    let markLeftSignStarted: () => void = () => undefined;
    const leftSignStarted = new Promise<void>((resolve) => {
      markLeftSignStarted = resolve;
    });
    let markLeftSignSettled: () => void = () => undefined;
    const leftSignSettled = new Promise<void>((resolve) => {
      markLeftSignSettled = resolve;
    });
    await page.route('**/api/vault/sign', async (route) => {
      markLeftSignStarted();
      await leftSignGate;
      // The page may have cancelled the request by now.
      await route.continue().catch(() => undefined);
      markLeftSignSettled();
    });
    await expect(page.getByText('Unit exported successfully')).toHaveCount(0);
    const leftDialog = await openExportDialog(page);
    await leftDialog
      .getByPlaceholder('Enter your vault password')
      .fill(password);
    await leftDialog
      .getByRole('button', { name: 'Export', exact: true })
      .click();
    await leftSignStarted;
    await expect(
      leftDialog.getByRole('button', { name: 'Exporting...', exact: true }),
    ).toBeDisabled();

    await page.goBack();
    await page.waitForURL(/\/units(?:[/?#]|$)/);
    releaseLeftSign();
    await leftSignSettled;
    const cancelledMessage =
      'Export cancelled: you left the page before signing finished';
    const exportOutcome = page.getByText(
      new RegExp(`^(Unit exported successfully|${cancelledMessage})$`),
    );
    await expect(exportOutcome.first()).toHaveText(cancelledMessage);
    await expect(page.getByText('Unit exported successfully')).toHaveCount(0);
    await page.unroute('**/api/vault/sign');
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
