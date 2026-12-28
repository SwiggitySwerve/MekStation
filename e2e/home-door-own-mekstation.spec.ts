/**
 * A friend joins from their own MekStation: a second server with its own data
 * on another port. The battle is played in the friend's browser on the host's
 * address, and when it ends it is in the friend's own Replay Library.
 */
import {
  expect,
  request as apiRequest,
  test,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { openSqliteEvidenceReader } from './fixtures/sqliteEvidenceReader';
import { createMatch } from './helpers/createMatch';
import {
  advanceToMovement,
  captureMatchCreation,
  deleteIdentities,
  openContextPage,
  pass,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
import {
  closeDoor,
  fillHomeAddress,
  openDoor,
  picture,
} from './helpers/homeDoor';
import {
  HOME_PASSWORD,
  hostHomeLobby,
  launchHomeBattle,
  matchingRequest,
} from './helpers/homeDoorAllow';
import { OWN_SERVER, startOwnServer } from './helpers/ownServer';
import { resumeSeatAfterRestart } from './helpers/serverRestartEvidence';
import { closeBattlePanel, openBattleDetails } from './helpers/sharedBattle';

async function joinFromHome(friend: Page, door: { url: string; code: string }) {
  const join = friend.getByTestId('away-games');
  await fillHomeAddress(join, door.url);
  await join.getByLabel('Invitation Code').fill(door.code);
  await join.getByLabel('Your Name').fill('Robin');
  const [game] = await Promise.all([
    friend.context().waitForEvent('page'),
    join.getByRole('button', { name: 'Join With Code' }).click(),
  ]);
  return { game, join };
}

async function finishAndKeepCopy(game: Page, join: Locator, matchId: string) {
  await openBattleDetails(game, 'Match Details');
  await game.getByTestId('concede-button').click();
  await game.getByTestId('concede-button-confirm').click();

  // A finished game moves below ongoing ones, including older campaigns.
  await expect(join.getByTestId(`away-game-${matchId}`)).toContainText(
    'in your Replay Library',
    {
      timeout: 75_000,
    },
  );
}

test.afterEach(({ request }) => closeDoor(request));

test('a friend joins from their own MekStation and keeps the battle', async ({
  browser,
  request,
}, info) => {
  test.skip(
    !existsSync(OWN_SERVER),
    'Needs a production build to start twice.',
  );
  test.setTimeout(180_000);
  const dataDir = mkdtempSync(path.join(tmpdir(), 'friends-mekstation-'));
  const [host, friend] = await Promise.all([
    openContextPage(browser),
    openContextPage(browser),
  ]);
  const { id } = await seedIdentity(request, 'Dana', HOME_PASSWORD);
  let server: ChildProcess | undefined;
  try {
    const friends = await startOwnServer(dataDir);
    server = friends.server;

    const { match, door } = await hostHomeLobby(host);
    await friend.goto(`${friends.url}/multiplayer`);
    const { game, join } = await joinFromHome(friend, door);
    // The browser goes on by itself, with the seat this MekStation was given.
    await game.waitForURL(
      `${door.url}/multiplayer/lobby/${match.roomCode}?game=${match.matchId}`,
    );
    await expect(join).toContainText(
      'A copy of each battle is kept here once it is over.',
    );
    await picture(
      friend,
      info,
      'friend-joined',
      join.getByRole('button', { name: 'Open as Robin' }),
    );

    await launchHomeBattle(host, game);
    await finishAndKeepCopy(game, join, match.matchId);
    await friend.goto(`${friends.url}/replay-library`);
    const row = friend.getByTestId(`replay-row-${match.matchId}`);
    await expect(row).toContainText('Dana vs Robin');
    await picture(friend, info, 'friend-library');
    await row
      .getByRole('link', { name: /watch/i })
      .or(row.getByRole('button', { name: /watch/i }))
      .first()
      .click();
    await expect(
      friend.getByRole('heading', { name: 'Dana vs Robin' }),
    ).toBeVisible();
    await expect(friend.getByText('Press Play to start')).toBeVisible();
    await picture(friend, info, 'friend-replay');
  } finally {
    server?.kill();
    await deleteIdentities(request, [id]);
    await Promise.all([host.context().close(), friend.context().close()]);
    rmSync(dataDir, { recursive: true, force: true });
  }
});

/** A live record stays on the host. Read its exact rows there, including the proofs. */
function savedBattle(dataDir: string, matchId: string) {
  const db = openSqliteEvidenceReader(path.join(dataDir, 'matches.db'));
  try {
    const [battle] = db.select<{ seats: string; header: string }>(
      `SELECT json_extract(meta_json, '$.seats') AS seats, header_json AS header
       FROM mp_matches JOIN mp_match_records USING (match_id)
       WHERE match_id = ?`,
      [matchId],
    );
    if (!battle) throw new Error('No saved battle');
    return {
      seats: JSON.parse(battle.seats) as unknown,
      header: battle.header,
      entries: db.select<{ event_json: string; signature: string }>(
        `SELECT e.*, r.actor_id, r.command_id, r.event_count
         FROM mp_match_events e LEFT JOIN mp_command_receipts r
           ON e.match_id = r.match_id AND e.sequence BETWEEN r.first_revision AND r.last_revision
         WHERE e.match_id = ? ORDER BY e.sequence`,
        [matchId],
      ),
    };
  } finally {
    db.close();
  }
}

interface IHoldFrame {
  readonly kind: string;
  readonly matchId: string;
  readonly playerId: string;
  readonly intentId: string;
  readonly intent: {
    readonly kind: string;
    readonly unitId: string;
    readonly movementType?: string;
  };
}

/** Observe the guest's Hold Position on the new connection, without routing its socket. */
function observeHolds(game: Page): IHoldFrame[] {
  const holds: IHoldFrame[] = [];
  game.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== '/api/multiplayer/socket') return;
    socket.on('framesent', ({ payload }) => {
      const frame = JSON.parse(payload.toString()) as IHoldFrame;
      if (
        frame.kind === 'Intent' &&
        frame.intent.kind === 'Move' &&
        frame.intent.movementType === 'stationary'
      )
        holds.push(frame);
    });
  });
  return holds;
}

for (const mode of ['device', 'password'] as const) {
  test(`Resume Battle brings an open guest page back after the host dies mid-turn (${mode})`, async ({
    browser,
  }, info) => {
    await restartBattle(browser, info, mode);
  });
}

async function restartBattle(
  browser: Browser,
  info: TestInfo,
  mode: 'device' | 'password',
) {
  test.skip(
    !existsSync(OWN_SERVER),
    'Needs a production build to start twice.',
  );
  test.setTimeout(180_000);
  const dataDir = mkdtempSync(path.join(tmpdir(), 'restarted-host-'));
  const host = await openContextPage(browser);
  const friend = await openContextPage(browser);
  let server: ChildProcess | undefined;
  try {
    // The friend uses Playwright's server. Only the host's child process dies.
    const own = await startOwnServer(dataDir);
    server = own.server;
    if (mode === 'password') {
      const local = await apiRequest.newContext({ baseURL: own.url });
      try {
        await seedIdentity(local, 'Dana', HOME_PASSWORD);
      } finally {
        await local.dispose();
      }
    }
    const { match, hostToken } = await captureMatchCreation(host, async () => {
      await host.goto(`${own.url}/multiplayer`);
      if (mode === 'password') {
        await host.getByLabel('Vault Password').fill(HOME_PASSWORD);
        await host.getByLabel('Display name').fill('Dana');
      } else {
        await expect(host.getByTestId('device-name')).toBeVisible();
      }
      await createMatch(host);
    });
    await host.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/);
    const door = await openDoor(host);
    await friend.goto('/multiplayer');
    const { game, join } = await joinFromHome(friend, door);
    await launchHomeBattle(host, game);
    // Put Robin first. Leave that activation waiting across the restart.
    await advanceToMovement(game, host);
    const before = savedBattle(dataDir, match.matchId);
    expect(before.seats).toMatchObject([
      { slotId: 'alpha-1', occupant: { playerId: hostToken.playerId } },
      {
        slotId: 'bravo-1',
        occupant: { displayName: 'Robin', playerId: expect.any(String) },
      },
    ]);
    expect(before.header).toBeTruthy();
    expect(before.entries.at(-1)?.signature).toBeTruthy();

    const holds = observeHolds(game);
    const exited = once(server, 'exit');
    expect(server.kill('SIGKILL')).toBe(true);
    expect(await exited).toEqual([null, 'SIGKILL']);
    await host.close();
    server = (await startOwnServer(dataDir, Number(new URL(own.url).port)))
      .server;
    const resumed = await host.context().newPage();
    await resumed.goto(`${own.url}/multiplayer`);
    if (mode === 'password') {
      await resumed.getByLabel('Vault Password').fill(HOME_PASSWORD);
      await resumed.getByRole('button', { name: 'Sign In' }).click();
      await expect(resumed.getByLabel('Vault Password')).toHaveCount(0);
    }
    const row = resumed.getByTestId('match-browser-running-row');
    const resume = row.getByRole('button', { name: /^Resume Battle/ });
    await expect(resume).toBeVisible({ timeout: 20_000 });
    await picture(resumed, info, 'resume-battle', row);
    await resume.click();

    // No reload, no second invitation, no click on the guest page until the
    // returning player gives the order. Its effect must reach the other seat.
    await resumeSeatAfterRestart(resumed);
    await resumeSeatAfterRestart(game);
    await pass(game).click();
    await expect(pass(resumed)).toBeEnabled({ timeout: 20_000 });
    const after = savedBattle(dataDir, match.matchId);
    expect(after.seats).toEqual(before.seats);
    expect(after.header).toEqual(before.header);
    expect(after.entries.slice(0, before.entries.length)).toEqual(
      before.entries,
    );
    expect(holds).toMatchObject([
      {
        matchId: match.matchId,
        playerId: expect.any(String),
        intentId: expect.any(String),
        intent: { unitId: expect.any(String) },
      },
    ]);
    const [
      {
        playerId,
        intentId,
        intent: { unitId },
      },
    ] = holds;
    expect(before.seats).toMatchObject([
      { slotId: 'alpha-1' },
      { slotId: 'bravo-1', occupant: { playerId } },
    ]);
    const appended = after.entries.slice(before.entries.length);
    expect(appended).toMatchObject([
      { actor_id: playerId, command_id: intentId, event_count: 2 },
      { actor_id: playerId, command_id: intentId, event_count: 2 },
    ]);
    for (const { signature } of appended) expect(signature).toBeTruthy();
    expect(
      appended.map(({ event_json }) => JSON.parse(event_json) as unknown),
    ).toMatchObject([
      {
        type: 'movement_declared',
        actorId: unitId,
        payload: { unitId, movementType: 'stationary', intentId },
      },
      {
        type: 'movement_locked',
        actorId: unitId,
        payload: { unitId },
      },
    ]);
    await openBattleDetails(resumed, 'Match Details');
    const control = resumed.getByTestId('home-door-control');
    await expect(control).toContainText('Robin (connected)');
    const address = control.getByText(door.url, { exact: true });
    await expect(address).toBeHidden();
    await picture(resumed, info, 'resumed-home-network');
    await control.getByText('Invitation for Other Devices').click();
    await expect(address).toBeVisible();
    await picture(resumed, info, 'resumed-invitation');
    await closeBattlePanel(resumed);

    // The friend's own MekStation also finds the host again and keeps the end.
    await finishAndKeepCopy(game, join, match.matchId);
    await expect(control).toContainText(
      'Closes automatically about 10 minutes after battle.',
    );
    await expect(
      control.getByRole('button', { name: 'Close Guest Access' }),
    ).toBeVisible();
    await picture(resumed, info, 'finished-home-network', control);
  } finally {
    server?.kill();
    await Promise.all([host.context().close(), friend.context().close()]);
    rmSync(dataDir, { recursive: true, force: true });
  }
}

/** End the previous invitation. The next lobby has a different match and code. */
async function nextLobby(host: Page) {
  await host.getByRole('button', { name: 'Turn Off' }).click();
  await host.getByRole('button', { name: 'Lobby Actions' }).click();
  await host.getByRole('menuitem', { name: 'End Lobby' }).click();
  await host.getByRole('button', { name: 'End Lobby' }).click();
  await host.waitForURL(/\/multiplayer$/);
  await createMatch(host);
  await host.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/);
  return openDoor(host);
}

test('Allow remembers a friend’s own MekStation for another lobby until Forget', async ({
  browser,
  request,
}, info) => {
  test.skip(
    !existsSync(OWN_SERVER),
    'Needs a production build to start twice.',
  );
  test.setTimeout(180_000);
  const dataDir = mkdtempSync(path.join(tmpdir(), 'remembered-friend-'));
  const host = await openContextPage(browser);
  const friend = await openContextPage(browser);
  const { id } = await seedIdentity(request, 'Dana', HOME_PASSWORD);
  let server: ChildProcess | undefined;
  try {
    const own = await startOwnServer(dataDir);
    server = own.server;
    const { door } = await hostHomeLobby(host);
    await friend.goto(`${own.url}/multiplayer`);
    const form = friend.getByTestId('away-games');
    const word = form.getByTestId('away-check-word');
    const ask = async (address: string) => {
      await fillHomeAddress(form, address);
      await form.getByLabel('Your Name').fill('Pat');
      await form.getByRole('button', { name: 'Ask to Join' }).click();
    };
    // The click opens the tab; the host's answer sends it to the game.
    const [first] = await Promise.all([
      friend.context().waitForEvent('page'),
      ask(door.url),
    ]);
    const invitation = await matchingRequest(host, 'Pat', word);
    await picture(friend, info, 'own-check-word', word);
    await picture(host, info, 'own-allow', invitation);
    await invitation.getByRole('button', { name: 'Allow' }).click();
    await expect(first.locator('[data-slot-id="bravo-1"]')).toContainText(
      'You',
      { timeout: 20_000 },
    );
    await first.close();

    // New browser cookies cannot be the evidence for this device.
    await friend.context().clearCookies();
    const second = await nextLobby(host);
    const [again] = await Promise.all([
      friend.context().waitForEvent('page'),
      ask(second.url),
    ]);
    await expect(again.locator('[data-slot-id="bravo-1"]')).toContainText(
      'You',
      { timeout: 20_000 },
    );
    await expect(host.getByTestId('home-door-request')).toHaveCount(0);
    await host.getByText('Remembered Devices').click();
    const device = host
      .getByTestId('home-door-device')
      .filter({ hasText: 'Pat' });
    await picture(host, info, 'own-forget', device);
    const identity = `${second.url}/api/door/identity`;
    expect((await again.request.post(identity)).status()).toBe(200);
    await device.getByRole('button', { name: 'Forget' }).click();
    await expect(device).toHaveCount(0);
    expect((await again.request.post(identity)).status()).toBe(403);
    await again.close();

    const third = await nextLobby(host);
    await ask(third.url);
    const needsPermission = await matchingRequest(host, 'Pat', word);
    await needsPermission.getByRole('button', { name: 'Decline' }).click();
    await expect(needsPermission).toHaveCount(0);
  } finally {
    server?.kill();
    await deleteIdentities(request, [id]);
    await Promise.all([host.context().close(), friend.context().close()]);
    rmSync(dataDir, { recursive: true, force: true });
  }
});
