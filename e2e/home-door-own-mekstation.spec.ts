/**
 * A friend joins from their own MekStation: a second server with its own data
 * on another port. The battle is played in the friend's browser on the host's
 * address, and when it ends it is in the friend's own Replay Library.
 */
import { expect, test } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createMatch } from './helpers/createMatch';
import {
  captureMatchCreation,
  deleteIdentities,
  markReady,
  openContextPage,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
import { closeDoor, openDoor, picture } from './helpers/homeDoor';
import { openBattleDetails } from './helpers/sharedBattle';

const PASSWORD = 'HomeDoorPassword123!';
const SERVER = path.resolve('.next/standalone/server.js');

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer().on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() =>
        typeof address === 'object' && address
          ? resolve(address.port)
          : reject(new Error('no port')),
      );
    });
  });
}

/** The friend's computer: the same build with an empty data folder. */
async function startFriendsServer(
  dataDir: string,
): Promise<{ url: string; server: ChildProcess }> {
  const port = await freePort();
  const server = spawn(process.execPath, [SERVER], {
    stdio: 'ignore',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      PORT: String(port),
      DATABASE_PATH: path.join(dataDir, 'mekstation.db'),
      MULTIPLAYER_STORE: 'durable',
      MULTIPLAYER_DB_PATH: path.join(dataDir, 'matches.db'),
    },
  });
  const url = `http://127.0.0.1:${port}`;
  await expect
    .poll(
      () =>
        fetch(`${url}/api/health`).then(
          (res) => res.ok,
          () => false,
        ),
      { timeout: 60_000 },
    )
    .toBe(true);
  return { url, server };
}

test.afterEach(({ request }) => closeDoor(request));

test('a friend joins from their own MekStation and keeps the battle', async ({
  browser,
  request,
}, info) => {
  test.skip(!existsSync(SERVER), 'Needs a production build to start twice.');
  test.setTimeout(180_000);
  const dataDir = mkdtempSync(path.join(tmpdir(), 'friends-mekstation-'));
  const [host, friend] = await Promise.all([
    openContextPage(browser),
    openContextPage(browser),
  ]);
  const { id } = await seedIdentity(request, 'Dana', PASSWORD);
  let server: ChildProcess | undefined;
  try {
    const friends = await startFriendsServer(dataDir);
    server = friends.server;

    await host.goto('/multiplayer');
    await host.getByLabel('Vault Password').fill(PASSWORD);
    await host.getByLabel('Display name').fill('Dana');
    const { match } = await captureMatchCreation(host, () => createMatch(host));
    await host.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/);
    const door = await openDoor(host);

    await friend.goto(`${friends.url}/multiplayer`);
    const join = friend.getByTestId('away-games');
    await join.getByLabel('Address').fill(door.url);
    await join.getByLabel('Code').fill(door.code);
    await join.getByLabel('Your Name').fill('Robin');
    const [game] = await Promise.all([
      friend.context().waitForEvent('page'),
      join.getByRole('button', { name: 'Join Game' }).click(),
    ]);
    // The browser goes on by itself, with the seat this MekStation was given.
    await game.waitForURL(`${door.url}/multiplayer/lobby/${match.roomCode}`);
    await expect(join).toContainText(
      'A copy of each battle is kept here once it is over.',
    );
    await picture(
      friend,
      info,
      'friend-joined',
      join.getByRole('button', { name: 'Open the Game' }),
    );

    await markReady(host, 'alpha-1');
    await markReady(game, 'bravo-1');
    await host.getByRole('button', { name: 'Launch match' }).click();
    for (const page of [host, game])
      await expect(page.getByTestId('networked-game-surface')).toBeVisible({
        timeout: 60_000,
      });
    await openBattleDetails(game, 'Match Details');
    await game.getByTestId('concede-button').click();
    await game.getByTestId('concede-button-confirm').click();

    await expect(join).toContainText('in your Replay Library', {
      timeout: 30_000,
    });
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
