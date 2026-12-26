/**
 * A friend at home joins one battle on their phone: the host opens the
 * door in the lobby, the friend enters through this computer's home network
 * address with the code, takes a seat, and is gone when the host turns it off.
 */
import { devices, expect, test } from '@playwright/test';

import {
  connectLobby,
  deleteIdentities,
  markReady,
  openContextPage,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
import { closeDoor, openDoor, pickNetwork, picture } from './helpers/homeDoor';
import { resumeSeatAfterRestart } from './helpers/serverRestartEvidence';
import { battleAdvance, openBattleDetails } from './helpers/sharedBattle';

const PASSWORD = 'HomeDoorPassword123!';

test.afterEach(({ request }) => closeDoor(request));

test('a friend joins the battle over the home network with the code', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(120_000);
  const host = await openContextPage(browser);
  // One pixel a point: a runner draws the map without a graphics card.
  const phone = await browser.newContext({
    ...devices['Pixel 7'],
    deviceScaleFactor: 1,
  });
  const friend = await phone.newPage();
  const eve = await openContextPage(browser);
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
    const { matchId, roomCode } = (await created.json()) as {
      matchId: string;
      roomCode: string;
    };

    await host.goto(`/multiplayer/lobby/${roomCode}`);
    await connectLobby(host, PASSWORD);
    const door = host.getByTestId('home-door-control');
    const open = door.getByRole('button', { name: 'Let a Friend Join' });
    await expect(open).toBeVisible({ timeout: 20_000 });
    await pickNetwork(door);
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
    await friend.getByRole('button', { name: 'Join Game' }).click();
    await expect(friend.getByRole('alert')).toBeVisible();
    // The picture code opens the same page with the code filled in.
    const typed = code.replace(' ', '');
    await friend.goto(`${url}/?code=${typed}&game=${matchId}`);
    await expect(friend.getByLabel('Code')).toHaveValue(typed);
    await picture(friend, info, 'friend-code');
    // A phone's keyboard may write the code small.
    await friend.getByLabel('Code').fill(code.toLowerCase());
    await friend.getByLabel('Your Name').fill('Robin');
    // Lose the first seat lookup after the successful join redirect.
    // Its retry must stay on this game even if the room code is reused.
    await friend.route(
      '**/api/door/identity',
      (route) => route.abort('internetdisconnected'),
      { times: 1 },
    );
    await friend.getByRole('button', { name: 'Join Game' }).tap();
    await expect(friend).toHaveURL(
      url + '/multiplayer/lobby/' + roomCode + '?game=' + matchId,
    );
    await expect(
      friend.getByRole('heading', { name: 'Waiting for the Host' }),
    ).toBeVisible();
    await expect(
      friend.getByRole('link', { name: 'Enter Code' }),
    ).toHaveAttribute('href', '/?game=' + matchId);
    await picture(friend, info, 'interrupted-join');

    await expect(friend.getByText('Robin').first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(door).toContainText('Robin (connected)');
    await expect(friend.getByTestId('home-door-control')).toHaveCount(0);
    await picture(host, info, 'door-open');
    await picture(friend, info, 'friend-lobby');

    // Eve comes in too, but both seats are taken.
    const enterAsEve = async (at: { url: string; code: string }) => {
      await eve.goto(at.url);
      await eve.getByLabel('Code').fill(at.code);
      await eve.getByLabel('Your Name').fill('Eve');
      await eve.getByRole('button', { name: 'Join Game' }).click();
    };
    await enterAsEve({ url, code });
    await expect(door).toContainText('Eve');
    // The door serves an outsider nothing more once the battle runs, not even
    // the rest of a page that is still loading.
    await expect(eve.getByTestId('multiplayer-lobby-full')).toBeVisible({
      timeout: 30_000,
    });

    await markReady(host, 'alpha-1');
    await markReady(friend, 'bravo-1');
    await host.getByRole('button', { name: 'Launch match' }).click();
    await expect(battleAdvance(friend)).toContainText('Roll Initiative', {
      timeout: 60_000,
    });
    // A phone sleeps and wakes up; the battle is still there to play.
    await phone.setOffline(true);
    await phone.setOffline(false);
    await battleAdvance(friend).tap();
    for (const page of [host, friend])
      await expect(
        page
          .getByText(/won initiative|choosing the order/i)
          .filter({ visible: true })
          .first(),
      ).toBeVisible();

    const started =
      'This battle has already started. Use the browser you joined with.';
    await picture(eve, info, 'no-seat-running');
    await eve.getByRole('button', { name: 'Try Again' }).click();
    await expect(eve.getByRole('alert')).toHaveText(started);
    await picture(eve, info, 'no-seat-started');

    // Nothing else of the app is reachable from there.
    const campaigns = await friend.request.get(`${url}/api/campaigns`);
    expect(campaigns.status()).toBe(403);

    // With everybody there the board has the whole height; the code and Turn
    // Off are in the menu.
    await expect(door).toBeHidden();
    await openBattleDetails(host, 'Match Details');
    await expect(door).toContainText(
      'Robin (connected), Eve (not in this battle)',
    );
    await picture(host, info, 'door-battle-menu');
    await host.getByRole('button', { name: 'Turn Off' }).click();
    await expect(host.getByRole('button', { name: 'Turn Off' })).toHaveCount(0);
    await expect(friend.request.get(url)).rejects.toThrow();

    // Keep the phone asleep long enough to see who the host is waiting for.
    await phone.setOffline(true);
    const again = await openDoor(host);
    await expect(door).toContainText('Robin is away');
    await picture(host, info, 'door-battle-away', door);
    await eve.context().clearCookies();
    await enterAsEve(again);
    await expect(eve.getByRole('alert')).toHaveText(started);
    await picture(eve, info, 'stranger-started');
    // The open tab finds the host by itself, without another invitation.
    await phone.setOffline(false);
    await resumeSeatAfterRestart(friend);
    await expect(host.getByTestId('match-pause-overlay')).toHaveCount(0);
    await expect(door).toBeHidden();
    await picture(host, info, 'door-battle-back');

    // Refresh the original lobby URL even though the battle now goes by id.
    await friend.reload();
    await resumeSeatAfterRestart(friend);
    await friend.close();
    const reopened = await phone.newPage();
    await reopened.goto(again.url);
    await reopened.waitForURL(new RegExp(`/multiplayer/lobby/${matchId}$`));
    await resumeSeatAfterRestart(reopened);

    // Losing the session, unlike losing the connection, needs the host.
    await phone.clearCookies({ name: /^mekstation_door_session_/ });
    await closeDoor(request);
    await openDoor(host);
    await expect(
      reopened.getByText('Ask the host to let you back in.'),
    ).toBeVisible({
      timeout: 30_000,
    });
    const enter = reopened.getByRole('link', { name: 'Enter Code' });
    await expect(enter).toHaveAttribute('href', `/?game=${matchId}`);
    await picture(reopened, info, 'friend-needs-code', enter);
    await enter.click();
    await expect(reopened.getByLabel('Code')).toBeVisible();
  } finally {
    await deleteIdentities(request, [id]);
    await Promise.all([
      host.context().close(),
      phone.close(),
      eve.context().close(),
    ]);
  }
});
