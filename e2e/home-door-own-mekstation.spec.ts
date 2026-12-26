/**
 * A friend joins from their own MekStation: a second server with its own data
 * on another port. The battle is played in the friend's browser on the host's
 * address, and when it ends it is in the friend's own Replay Library.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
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
  markReady,
  openContextPage,
  pass,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
import { closeDoor, openDoor, picture } from './helpers/homeDoor';
import { OWN_SERVER, startOwnServer } from './helpers/ownServer';
import { resumeSeatAfterRestart } from './helpers/serverRestartEvidence';
import { closeBattlePanel, openBattleDetails } from './helpers/sharedBattle';

const PASSWORD = 'HomeDoorPassword123!';

async function joinFromHome(friend: Page, door: { url: string; code: string }) {
  const join = friend.getByTestId('away-games');
  await join.getByLabel('Address').fill(door.url);
  await join.getByLabel('Code').fill(door.code);
  await join.getByLabel('Your Name').fill('Robin');
  const [game] = await Promise.all([
    friend.context().waitForEvent('page'),
    join.getByRole('button', { name: 'Join Game' }).click(),
  ]);
  return { game, join };
}

async function launch(host: Page, game: Page) {
  await markReady(host, 'alpha-1');
  await markReady(game, 'bravo-1');
  await host.getByRole('button', { name: 'Launch match' }).click();
  for (const page of [host, game])
    await expect(page.getByTestId('networked-game-surface')).toBeVisible({
      timeout: 60_000,
    });
}

async function finishAndKeepCopy(game: Page, join: Locator) {
  await openBattleDetails(game, 'Match Details');
  await game.getByTestId('concede-button').click();
  await game.getByTestId('concede-button-confirm').click();

  await expect(join).toContainText('in your Replay Library', {
    timeout: 75_000,
  });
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
  const { id } = await seedIdentity(request, 'Dana', PASSWORD);
  let server: ChildProcess | undefined;
  try {
    const friends = await startOwnServer(dataDir);
    server = friends.server;

    await host.goto('/multiplayer');
    await host.getByLabel('Vault Password').fill(PASSWORD);
    await host.getByLabel('Display name').fill('Dana');
    const { match } = await captureMatchCreation(host, () => createMatch(host));
    await host.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/);
    const door = await openDoor(host);

    await friend.goto(`${friends.url}/multiplayer`);
    const { game, join } = await joinFromHome(friend, door);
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

    await launch(host, game);
    await finishAndKeepCopy(game, join);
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
      entries: db.select(
        'SELECT * FROM mp_match_events WHERE match_id = ? ORDER BY sequence',
        [matchId],
      ),
    };
  } finally {
    db.close();
  }
}

test('Resume Battle brings an open guest page back after the host dies mid-turn', async ({
  browser,
}, info) => {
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
    const { match, hostToken } = await captureMatchCreation(host, async () => {
      await host.goto(`${own.url}/multiplayer`);
      await expect(host.getByTestId('device-name')).toBeVisible();
      await createMatch(host);
    });
    await host.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/);
    const door = await openDoor(host);
    await friend.goto('/multiplayer');
    const { game, join } = await joinFromHome(friend, door);
    await launch(host, game);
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

    const exited = once(server, 'exit');
    expect(server.kill('SIGKILL')).toBe(true);
    expect(await exited).toEqual([null, 'SIGKILL']);
    await host.close();
    server = (await startOwnServer(dataDir, Number(new URL(own.url).port)))
      .server;
    const resumed = await host.context().newPage();
    await resumed.goto(`${own.url}/multiplayer`);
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
    expect(after.entries.length).toBeGreaterThan(before.entries.length);
    expect(after.entries.slice(0, before.entries.length)).toEqual(
      before.entries,
    );
    await openBattleDetails(resumed, 'Match Details');
    const control = resumed.getByTestId('home-door-control');
    await expect(control).toContainText(door.url);
    await expect(control).toContainText('Robin (connected)');
    await picture(resumed, info, 'resumed-home-network');
    await closeBattlePanel(resumed);

    // The friend's own MekStation also finds the host again and keeps the end.
    await finishAndKeepCopy(game, join);
    await expect(control).toContainText(
      'The home connection closes by itself after the battle.',
    );
    await expect(
      control.getByRole('button', { name: 'Turn Off' }),
    ).toBeVisible();
    await picture(resumed, info, 'finished-home-network', control);
  } finally {
    server?.kill();
    await Promise.all([host.context().close(), friend.context().close()]);
    rmSync(dataDir, { recursive: true, force: true });
  }
});
