/**
 * A device has its identity by itself. On a MekStation nobody has used yet, a
 * player hosts a battle and a co-op campaign without a password or a visit to
 * Settings, and can still choose to have one.
 */
import { expect, test, type Page } from '@playwright/test';
import { type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createMatch } from './helpers/createMatch';
import {
  connectLobby,
  markReady,
  openContextPage,
} from './helpers/gmTwoPlayerMatchFlow';
import { OWN_SERVER, startOwnServer } from './helpers/ownServer';

const PASSWORD = 'DeviceIdentity123!';

/** A new browser on the same computer, which remembers no sign-in. */
async function askedForPassword(page: Page, url: string): Promise<boolean> {
  await page.goto(`${url}/multiplayer`);
  const asked = page.getByLabel('Vault Password');
  await expect(asked.or(page.getByTestId('device-name'))).toBeVisible({
    timeout: 20_000,
  });
  return asked.isVisible();
}

test('plays without a password, and asks for one only by choice', async ({
  browser,
}) => {
  test.skip(
    !existsSync(OWN_SERVER),
    'Needs a production build to start twice.',
  );
  test.setTimeout(180_000);
  const dataDir = mkdtempSync(path.join(tmpdir(), 'new-mekstation-'));
  let server: ChildProcess | undefined;
  try {
    const own = await startOwnServer(dataDir);
    server = own.server;
    const { url } = own;
    const page = await openContextPage(browser);

    await test.step('host a battle under a chosen name', async () => {
      await page.goto(`${url}/multiplayer`);
      await page.getByRole('button', { name: 'Change Name' }).click();
      await page
        .getByLabel('Name on This Device', { exact: true })
        .fill('Rook');
      await page.getByRole('button', { name: 'Save Name' }).click();
      await expect(page.getByTestId('device-name')).toHaveText(
        /You play as Rook\./,
      );
      await createMatch(page);
      await expect(page).toHaveURL(/\/multiplayer\/lobby\//);
      const seat = page.locator('[data-slot-id="alpha-1"]');
      await expect(seat).toContainText('Rook');
      await markReady(page, 'alpha-1');
    });

    await test.step('come back to the lobby in another browser', async () => {
      const other = await openContextPage(browser);
      await other.goto(page.url());
      await expect(other.locator('[data-slot-id="alpha-1"]')).toContainText(
        'You',
        { timeout: 20_000 },
      );
      await expect(other.getByLabel('Vault Password')).toHaveCount(0);
      await other.context().close();
    });

    await test.step('host a co-op campaign', async () => {
      await page.goto(`${url}/gameplay/campaigns`);
      await expect(page.getByTestId('device-name')).toContainText('Rook');
      await page.getByTestId('create-coop-campaign-btn').click();
      await page.getByTestId('create-coop-submit-btn').click();
      await expect(page.getByTestId('coop-session-badge')).toContainText(
        'Co-op session: Host',
        { timeout: 30_000 },
      );
    });

    const identity = async (): Promise<{
      publicIdentity: object;
      hasPassword: boolean;
    }> => (await page.request.get(`${url}/api/vault/identity`)).json();
    const before = await identity();

    await test.step('choose a password; the identity stays the same', async () => {
      await page.goto(`${url}/settings#vault`);
      await page.getByRole('button', { name: 'Set a Password' }).click();
      await page.getByLabel('New Password').fill(PASSWORD);
      await page.getByLabel('Confirm Password').fill(PASSWORD);
      await page.getByLabel('Confirm Password').press('Enter');
      await expect(
        page.getByRole('button', { name: 'Remove Password', exact: true }),
      ).toBeVisible();
      await expect(page.getByText('Vault Unlocked')).toBeVisible();
      expect(await identity()).toEqual({ ...before, hasPassword: true });

      const other = await openContextPage(browser);
      expect(await askedForPassword(other, url)).toBe(true);
      const signIn = other.getByRole('button', { name: 'Sign In' });
      await other.getByLabel('Vault Password').fill('not the password');
      await signIn.click();
      await expect(other.getByLabel('Vault Password')).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      await other.getByLabel('Vault Password').fill(PASSWORD);
      await signIn.click();
      await expect(other.getByLabel('Vault Password')).toHaveCount(0);
      await other.context().close();
    });

    await test.step('remove the password', async () => {
      const waiting = await openContextPage(browser);
      expect(await askedForPassword(waiting, url)).toBe(true);
      await page.bringToFront();
      await page
        .getByRole('button', { name: 'Remove Password', exact: true })
        .click();
      await expect(page.getByText(/older version/i)).toBeVisible();
      await page.getByLabel('Current Password').fill(PASSWORD);
      await page
        .getByRole('button', { name: 'Remove Password', exact: true })
        .click();
      await expect(
        page.getByRole('button', { name: 'Set a Password' }),
      ).toBeVisible();
      expect(await identity()).toEqual(before);
      await waiting.bringToFront();
      await waiting.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(waiting.getByTestId('device-name')).toContainText('Rook');
      await expect(waiting.getByLabel('Vault Password')).toHaveCount(0);
      await waiting.context().close();
      const other = await openContextPage(browser);
      expect(await askedForPassword(other, url)).toBe(false);
      await other.context().close();
    });
  } finally {
    server?.kill();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('a password-protected identity signs in and reopens its lobby in another browser', async ({
  browser,
}) => {
  test.skip(!existsSync(OWN_SERVER), 'Needs a production build.');
  test.setTimeout(120_000);
  const dir = mkdtempSync(path.join(tmpdir(), 'locked-mekstation-'));
  let server: ChildProcess | undefined;
  try {
    const own = await startOwnServer(dir);
    server = own.server;
    const page = await openContextPage(browser);
    const displayName = 'R'.repeat(65);
    const created = await page.request.post(own.url + '/api/vault/identity', {
      data: { displayName, password: PASSWORD },
    });
    expect(created.status()).toBe(201);
    expect(await askedForPassword(page, own.url)).toBe(true);
    await page.getByLabel('Vault Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByLabel('Display Name', { exact: true })).toHaveValue(
      displayName.slice(0, 64),
    );
    await createMatch(page);
    await expect(page.locator('[data-slot-id="alpha-1"]')).toContainText(
      displayName.slice(0, 64),
    );
    const other = await openContextPage(browser);
    await other.goto(page.url());
    await connectLobby(other, PASSWORD);
    await expect(other.locator('[data-slot-id="alpha-1"]')).toContainText(
      'You',
    );
    await other.context().close();
    await page.goto(own.url + '/gameplay/campaigns');
    await page.getByTestId('create-coop-campaign-btn').click();
    await page.getByTestId('create-coop-password-input').fill(PASSWORD);
    await page.getByTestId('create-coop-submit-btn').click();
    await expect(page.getByTestId('coop-session-badge')).toContainText(
      'Co-op session: Host',
      { timeout: 30_000 },
    );
    const identity = await page.request.get(own.url + '/api/vault/identity');
    expect(await identity.json()).toMatchObject({
      publicIdentity: { displayName },
    });
    await page.context().close();
  } finally {
    server?.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});
