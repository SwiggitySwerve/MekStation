/**
 * A friend on another computer at home joins one battle: the host opens the
 * door in the lobby, the friend enters through this computer's home network
 * address with the code, takes a seat, and is gone when the host turns it off.
 */
import { expect, test, type Page, type TestInfo } from '@playwright/test';

import {
  connectLobby,
  deleteIdentities,
  openContextPage,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';

const PASSWORD = 'HomeDoorPassword123!';

/** The same moment on a phone and on a desk. */
async function picture(page: Page, info: TestInfo, name: string) {
  for (const size of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(size);
    await page.screenshot({
      animations: 'disabled',
      path: info.outputPath(`${name}-${size.width}.png`),
    });
  }
}

test('a friend joins the battle over the home network with the code', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(120_000);
  const [host, friend] = await Promise.all([
    openContextPage(browser),
    openContextPage(browser),
  ]);
  const { id } = await seedIdentity(request, 'Dana', PASSWORD);
  try {
    const auth = await request.post('/api/multiplayer/auth/token', {
      data: { password: PASSWORD },
    });
    const { token } = (await auth.json()) as { token: string };
    const created = await request.post('/api/multiplayer/matches', {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        displayName: 'Dana',
        layout: '1v1',
        config: { mapRadius: 5, turnLimit: 5 },
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const { roomCode } = (await created.json()) as { roomCode: string };

    await host.goto(`/multiplayer/lobby/${roomCode}`);
    await connectLobby(host, PASSWORD);
    const door = host.getByTestId('home-door-control');
    await expect(door).toBeVisible({ timeout: 20_000 });
    const network = door.getByLabel('Network');
    const open = door.getByRole('button', { name: 'Let a Friend Join' });
    if (await network.isVisible()) await network.selectOption({ index: 1 });
    test.skip(await open.isDisabled(), 'This computer has no home network.');
    await picture(host, info, 'door-closed');
    await open.click();

    const address = /http:\/\/[\d.]+:\d+/;
    await expect(door).toContainText(address);
    const shown = (await door.textContent()) ?? '';
    const url = address.exec(shown)?.[0] ?? '';
    const code = /Code\s*([A-Z0-9]{4} [A-Z0-9]{4})/.exec(shown)?.[1] ?? '';

    await friend.goto(url);
    await friend.getByLabel('Code').fill('AAAA AAAA');
    await friend.getByLabel('Your Name').fill('Robin');
    await friend.getByRole('button', { name: 'Join Battle' }).click();
    await expect(friend.getByRole('alert')).toBeVisible();
    await friend.getByLabel('Code').fill(code);
    await friend.getByLabel('Your Name').fill('Robin');
    await friend.getByRole('button', { name: 'Join Battle' }).click();

    await expect(friend.getByText('Robin').first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(door).toContainText('Robin (connected)');
    await expect(friend.getByTestId('home-door-control')).toHaveCount(0);
    await picture(host, info, 'door-open');
    await picture(friend, info, 'friend-lobby');

    // Nothing else of the app is reachable from there.
    const campaigns = await friend.request.get(`${url}/api/campaigns`);
    expect(campaigns.status()).toBe(403);

    await door.getByRole('button', { name: 'Turn Off' }).click();
    await expect(open).toBeVisible();
    await expect(friend.request.get(url)).rejects.toThrow();
  } finally {
    await deleteIdentities(request, [id]);
    await Promise.all([host.context().close(), friend.context().close()]);
  }
});
