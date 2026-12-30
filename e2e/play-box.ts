import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { startBox, browsers, pages } from '../scripts/e2e/play-box-network';
import { chooseUnit, createMatch } from './helpers/createMatch';
import {
  seedIdentity,
  markReady,
  captureMatchCreation,
  pass,
} from './helpers/gmTwoPlayerMatchFlow';
import { closeDoor, fillHomeAddress, openDoor } from './helpers/homeDoor';
import { battlePhase, phaseLine } from './helpers/sharedBattle';
import { playHidden } from './hidden-play';
import {
  checkResult,
  pendingUnits,
  waitForActivationChange,
} from './play-box-checks';
import {
  combatOrder,
  openingWalkPending,
  verifySheets,
} from './play-box-combat';
import { nextOrder, waitForTurnUpdate } from './play-box-orders';
import { events, seats, receipt } from './play-box-record';

const scenario = process.argv[3];
async function run() {
  const { host, friend, phone, restart, connect, delayGuestA } =
    await startBox();
  const finalRecord = new Map<Page, unknown[]>();
  function watchEnd(page: Page) {
    page.on('websocket', (socket) =>
      socket.on('framereceived', ({ payload }) => {
        const data = payload.toString();
        if (!data.includes('"record":') || !data.includes('"game_ended"'))
          return;
        const replay = JSON.parse(data).event?.payload?.record;
        if (Array.isArray(replay)) finalRecord.set(page, replay);
      }),
    );
  }
  const hidden = scenario === 'hidden';
  if (hidden) watchEnd(phone);
  const password = randomUUID() + 'aA1!';
  const device = scenario === 'device-restart' || scenario === 'device-battle';
  const two = scenario === 'two-restart';
  const signed = two || scenario === 'vault-restart';
  const requireResume = scenario === 'device-restart' || signed;
  const combat = scenario === 'combat' || scenario === 'roster';
  const noAttacks = scenario === 'battle' || scenario === 'device-battle';
  const fullBattle = combat || noAttacks;
  async function launch(phoneName: string, second = false) {
    const { match } = await captureMatchCreation(host, async () => {
      if (device) {
        await host.goto('/multiplayer');
        const identity = host.getByTestId('device-name');
        await expect(identity).toBeVisible({ timeout: 20000 });
        await identity.getByRole('button', { name: 'Change Name' }).click();
        await identity
          .getByLabel('Name on This Device', { exact: true })
          .fill('Dana');
        await identity.getByRole('button', { name: 'Save Name' }).click();
        await expect(identity).toContainText('You play as Dana');
        await expect(host.getByLabel('Vault Password')).toHaveCount(0);
        console.log('PROOF passwordless host renamed to Dana');
      } else {
        if (!second) await seedIdentity(host.request, 'Dana', password);
        await host.goto('/multiplayer');
        await expect(host.getByLabel('Display name')).toBeVisible();
        if (!second || (await host.getByLabel('Vault Password').isVisible()))
          await host.getByLabel('Vault Password').fill(password);
        await host.getByLabel('Display name').fill('Dana');
      }
      await host.getByLabel('Units per Player').selectOption('2');
      await host.getByLabel('Team Size').selectOption('2v1');
      await host.getByLabel('Turn Limit').fill('5');
      if (hidden) {
        await host.getByLabel('Map Radius').fill('8');
        await host.getByLabel('Hidden Information').selectOption('identified');
        await host.getByRole('button', { name: 'Create Match' }).click();
        return;
      }
      if (combat) await host.getByLabel('Map Radius').fill('4');
      await createMatch(
        host,
        combat
          ? { 'Bravo 1': 'Locust LCT-1V', 'Bravo 2': 'Locust LCT-1V' }
          : {},
      );
    });
    const door = await openDoor(host);
    expect(door.url).toBe('http://192.168.77.1:3816');
    console.log('Home connection open', match.matchId);
    await friend.goto('/multiplayer');
    const join = friend.getByTestId('away-games');
    await fillHomeAddress(join, door.url);
    await join.getByLabel('Invitation Code').fill(door.code);
    await join.getByLabel('Your Name').fill('Robin');
    const [game] = await Promise.all([
      friend.context().waitForEvent('page'),
      join.getByRole('button', { name: 'Join With Code' }).click(),
    ]);
    pages.push(game);
    game.setDefaultTimeout(20000);
    if (hidden) watchEnd(game);
    // Correlate the gameplay order sent by this page with its stored lock.
    const holds: {
      matchId: string;
      playerId: string;
      unitId: string;
      intentId: string;
    }[] = [];
    game.on('websocket', (socket) =>
      socket.on('framesent', ({ payload }) => {
        if (!new URL(socket.url()).pathname.endsWith('/api/multiplayer/socket'))
          return;
        const message = JSON.parse(payload.toString());
        if (
          message.kind === 'Intent' &&
          message.intent.kind === 'Move' &&
          message.intent.movementType === 'stationary'
        )
          holds.push({
            matchId: message.matchId,
            playerId: message.playerId,
            unitId: message.intent.unitId,
            intentId: message.intentId,
          });
      }),
    );
    await game.waitForURL(
      `${door.url}/multiplayer/lobby/${match.roomCode}?game=${match.matchId}`,
    );
    await phone.goto(door.url);
    if (scenario === 'code') {
      await phone
        .getByLabel('Code')
        .fill(door.code === 'AAAA AAAA' ? 'BBBB BBBB' : 'AAAA AAAA');
      await phone.getByLabel('Your Name').fill(phoneName);
      await phone.getByRole('button', { name: 'Join Game' }).click();
      await expect(phone.getByRole('alert')).toContainText(
        'That code is not right.',
      );
      console.log('PROOF invalid code refused with clear message');
    }
    await phone.getByLabel('Code').fill(door.code);
    await phone.getByLabel('Your Name').fill(phoneName);
    await phone.getByRole('button', { name: 'Join Game' }).click();
    const players = [host, game, phone];
    for (const [index, player] of players.entries()) {
      if (hidden) {
        const [first, second] = [
          ['Alpha 1', 'Alpha 2'],
          ['Alpha 3', 'Alpha 4'],
          ['Bravo 1', 'Bravo 2'],
        ][index];
        await chooseUnit(player, first, 'Warhammer WHM-6R');
        await chooseUnit(player, second, 'BattleMaster BLR-1G');
      }
      await markReady(player, ['alpha-1', 'alpha-3', 'bravo-1'][index]);
    }
    await host.getByRole('button', { name: 'Launch match' }).click();
    for (const page of players)
      await expect(page.getByTestId('networked-game-surface')).toBeVisible({
        timeout: 60000,
      });
    const record = () => events('host', match.matchId);
    console.log(
      'Launched',
      record().map((e) => e.type),
    );
    const original = seats(match.matchId);
    expect(
      original.map(
        (seat: { occupant: { displayName: string } }) =>
          seat.occupant.displayName,
      ),
    ).toEqual(['Dana', 'Dana', 'Robin', 'Robin', phoneName, phoneName]);
    console.log('PROOF six occupied seats, two per player');
    return { match, game, players, record, original, holds, join };
  }
  const other = two ? await launch('Kit') : undefined;
  if (other) await closeDoor(host.request);
  const untouched = other?.record();
  const { match, game, players, record, original, holds, join } = await launch(
    'Bea',
    two,
  );
  if (scenario === 'code') return;
  if (process.env.PLAY_BOX_DELAY_A === '1') delayGuestA();
  if (hidden) await playHidden(players, record);
  else {
    const earlyReturn = scenario === 'grace-return';
    const standIn = ['standin', 'link90', 'link300'].includes(scenario);
    async function resumeHost(before: ReturnType<typeof record>) {
      const lobby = host.url();
      await restart(requireResume);
      expect(record().slice(0, before.length)).toEqual(before);
      expect(seats(match.matchId)).toEqual(original);
      console.log('PROOF persisted seats and prefix', before.length);

      await host.goto('/multiplayer');
      if (signed) {
        await host.getByLabel('Vault Password').fill(password);
        await host
          .getByRole('button', { name: 'Sign In', exact: true })
          .click();
      }
      const rows = host.getByTestId('match-browser-running-row');
      if (other) await expect(rows).toHaveCount(2);
      const resume = (other ? rows.filter({ hasText: 'Bea' }) : host).getByRole(
        'button',
        { name: /^Resume Battle/ },
      );
      if (requireResume) {
        await expect(resume).toBeVisible({ timeout: 20000 });
        console.log('Resume Battle');
        await resume.click();
        await expect(host.getByTestId('networked-game-surface')).toBeVisible({
          timeout: 30000,
        });
      } else {
        await host.goto(lobby);
        await openDoor(host);
      }
      if (other) {
        const old = other.game.url();
        const response = await other.game.reload();
        expect(response?.status()).toBe(409);
        expect(other.game.url()).toBe(old);
        await expect(
          other.game.getByRole('heading', { name: 'Check the Battle' }),
        ).toBeVisible();
        await other.game.getByRole('link', { name: 'Not Now' }).click();
        await expect(
          other.game.getByRole('heading', { name: 'Game Not Opened' }),
        ).toBeVisible();
        await other.game
          .getByRole('link', { name: 'Back to Check the Battle' })
          .click();
        await expect(
          other.game.getByRole('link', { name: 'Open the Current Game' }),
        ).toBeVisible();
        console.log(
          'PROOF other lobby stayed put with 409',
          other.match.matchId,
        );
      }
      for (const guestPage of [game, phone]) {
        if (!requireResume || (signed && guestPage === phone)) {
          const res = await guestPage.reload();
          console.log('PROOF guest reload status', res?.status());
        }
        await expect(
          guestPage.getByTestId('networked-game-surface'),
        ).toBeVisible({ timeout: 30000 });
      }
      await expect(host.getByTestId('match-pause-overlay')).toHaveCount(0, {
        timeout: 30000,
      });
      await expect(pass(game)).toBeEnabled({ timeout: 30000 });
      console.log('PROOF both guests resumed, no code, device host', device);
    }
    async function disconnectGuest(before: ReturnType<typeof record>) {
      const pause = host.getByTestId('match-pause-overlay');
      const opponentPause = phone.getByTestId('match-pause-overlay');
      const choices = pause.getByRole('button', { name: /For Robin$/ });
      const takeOver = pause.getByRole('button', {
        name: 'Take Over For Robin',
        exact: true,
      });
      const started = performance.now();
      let noticed = 0;
      connect(false);
      try {
        if (scenario === 'link10') {
          await new Promise((r) => setTimeout(r, 10000));
          await expect(pause).toHaveCount(0);
        } else {
          await pause.waitFor({ state: 'visible', timeout: 120000 });
          noticed = performance.now();
          console.log(
            'PROOF host noticed after ms',
            Math.round(noticed - started),
          );
          await expect(pause).toContainText('Robin is away');
          await expect(pause).toContainText('Choose a substitute after 20 s');
          await expect(choices).toHaveCount(0);
          await expect(opponentPause).toBeVisible();
          await expect(
            opponentPause.getByRole('button', { name: /For Robin$/ }),
          ).toHaveCount(0);
          expect(record()).toEqual(before);
        }
        if (standIn) {
          // The server clock starts on socket loss, before the pause can render.
          // awayWaits.test.ts checks the exact boundary on a controlled clock.
          await choices.first().waitFor({ state: 'visible', timeout: 40000 });
          const offered = performance.now();
          console.log(
            'PROOF first substitute choice after visible pause ms',
            Math.round(offered - noticed),
          );
          expect(offered - noticed).toBeGreaterThanOrEqual(19000);
          await expect(takeOver).toBeEnabled();
          await expect(
            pause.getByRole('button', {
              name: 'Let The Computer Play For Robin',
              exact: true,
            }),
          ).toBeEnabled();
          const duration =
            scenario === 'link90' ? 90000 : scenario === 'link300' ? 300000 : 0;
          await new Promise((r) =>
            setTimeout(
              r,
              Math.max(0, duration - (performance.now() - started)),
            ),
          );
          expect(record()).toEqual(before);
          await expect(pause).toBeVisible();
          await expect(opponentPause).toBeVisible();
          await expect(
            opponentPause.getByRole('button', { name: /For Robin$/ }),
          ).toHaveCount(0);
          await takeOver.click();
          await expect(host.getByTestId('unit-control-notice')).toContainText(
            'Robin is away. You now command',
          );
          await expect(host.getByTestId('unit-control-notice')).toContainText(
            'until the next phase after they return.',
          );
          await expect(pass(host)).toBeEnabled();
        }
        if (standIn) {
          const changes = record().slice(before.length);
          expect(changes).toHaveLength(2);
          expect(new Set(changes.map((e) => e.actorId)).size).toBe(2);
          expect(record().slice(0, before.length)).toEqual(before);
          for (const change of changes)
            expect(change).toMatchObject({
              type: 'unit_control_changed',
              phase: 'movement',
              payload: {
                unitId: change.actorId,
                reason: 'owner-disconnected',
                ownerPlayerId: original[2].occupant.playerId,
                controllerPlayerId: original[0].occupant.playerId,
              },
            });
          console.log('PROOF stand-in', changes);
        } else expect(record()).toEqual(before);
        console.log(
          'PROOF no gameplay order during outage',
          Math.round(performance.now() - started),
        );
      } finally {
        connect(true);
      }
      if (earlyReturn) {
        // A fresh connection avoids waiting for the old TCP retransmission timer.
        const url = game.url();
        const response = await game.reload({
          waitUntil: 'domcontentloaded',
          timeout: 15000,
        });
        expect(response?.status()).toBe(200);
        expect(game.url()).toBe(url);
        await expect(pause).toHaveCount(0, { timeout: 15000 });
        const elapsed = performance.now() - noticed;
        expect(elapsed).toBeLessThan(20000);
        await expect(opponentPause).toHaveCount(0);
        await expect(pass(game)).toBeEnabled();
        expect(record()).toEqual(before);
        expect(seats(match.matchId)).toEqual(original);
        console.log(
          'PROOF resumed in grace without a substitute ms',
          Math.round(elapsed),
        );
      }
      if (standIn) {
        await expect(game.getByTestId('unit-control-notice')).toContainText(
          /You regain .+ and .+ next phase\./,
          { timeout: 60000 },
        );
        await expect(pass(game)).toHaveCount(0);
        await expect(pass(host)).toBeEnabled();
        expect(record().slice(before.length)).toHaveLength(2);
      }
    }
    let interrupted = false;
    for (let step = 0; step < 350; step++) {
      const before = record();
      if (before.at(-1)?.type === 'game_ended') break;

      const next = await nextOrder(players);
      if (!next) continue;
      let { action } = next;
      const { actor } = next;
      const pending = next.choosing ? await pendingUnits(actor) : 0;
      if (combat)
        action = await combatOrder(
          actor,
          action,
          actor === phone && openingWalkPending(before),
        );
      const phase = await phaseLine(host);
      const label = await action
        .filter({ visible: true })
        .evaluateAll((nodes) => nodes[0]?.textContent);
      if (label == null) continue;
      console.log(before.length, phase, label);
      if (
        !interrupted &&
        actor === game &&
        before.at(-1)?.phase === 'movement' &&
        !fullBattle
      ) {
        interrupted = true;
        console.log(
          'PROOF before',
          scenario,
          before.map((e) => e.id),
        );
        if (scenario === 'restart' || requireResume) await resumeHost(before);
        if (scenario === 'link10' || earlyReturn || standIn) {
          await disconnectGuest(before);
          if (standIn) continue;
        }
        const sent = holds.length;
        await action.click({ timeout: 5000 });
        if (scenario === 'reload') await game.reload();
        await expect(game.getByTestId('networked-game-surface')).toBeVisible({
          timeout: 30000,
        });
        await expect
          .poll(() => record().length, { timeout: 20000 })
          .toBeGreaterThan(before.length);
        console.log('PROOF after', record().slice(before.length));
        const submitted = holds[sent];
        expect(submitted).toMatchObject({
          matchId: match.matchId,
          playerId: original[2].occupant.playerId,
          unitId: expect.any(String),
          intentId: expect.any(String),
        });
        expect(record().slice(before.length)).toMatchObject([
          {
            type: 'movement_declared',
            actorId: submitted.unitId,
            payload: {
              unitId: submitted.unitId,
              intentId: submitted.intentId,
              movementType: 'stationary',
              mpUsed: 0,
              hexesMoved: 0,
            },
          },
          {
            type: 'movement_locked',
            actorId: submitted.unitId,
            payload: { unitId: submitted.unitId },
          },
        ]);
        expect(receipt(match.matchId, submitted.intentId)).toEqual([
          { actor_id: submitted.playerId, event_count: 2 },
        ]);
        expect(record().slice(0, before.length)).toEqual(before);
        console.log('PROOF accepted actor and intent', submitted);
      } else await action.click({ timeout: 5000 });
      await expect
        .poll(() => record().length, { timeout: 10000 })
        .toBeGreaterThan(before.length);
      if (next.choosing) {
        await waitForActivationChange(pending, () => pendingUnits(actor));
      } else await waitForTurnUpdate(players, phase, label);
      const phaseEvents = interrupted ? record() : [];
      const boundary = phaseEvents.findIndex(
        (e) => e.type === 'phase_changed' && e.payload.fromPhase === 'movement',
      );
      if (boundary >= 0) {
        if (standIn) {
          await expect(game.getByTestId('unit-control-notice')).toContainText(
            'Welcome back. You command',
            { timeout: 20000 },
          );
          const rows = record();
          const changes = rows.filter((e) => e.type === 'unit_control_changed');
          expect(changes).toHaveLength(4);
          const taken = changes
            .slice(0, 2)
            .map((e) => e.actorId)
            .sort();
          const returned = changes.slice(2);
          expect(boundary).toBeGreaterThan(0);
          expect(rows[boundary].payload.toPhase).toBe('weapon_attack');
          expect(rows.slice(boundary + 1, boundary + 3)).toEqual(returned);
          expect(returned.map((e) => e.actorId).sort()).toEqual(taken);
          for (const change of returned) {
            expect(change.phase).toBe('weapon_attack');
            expect(change.payload).toMatchObject({
              unitId: change.actorId,
              reason: 'owner-returned',
              ownerPlayerId: original[2].occupant.playerId,
              controllerPlayerId: original[2].occupant.playerId,
            });
          }
          console.log('PROOF handed back', returned);
        }
        if (earlyReturn || scenario === 'link10')
          expect(
            phaseEvents.filter((e) => e.type === 'unit_control_changed'),
          ).toHaveLength(0);
        if (other) {
          expect(other.record()).toEqual(untouched);
          expect(seats(other.match.matchId)).toEqual(other.original);
          console.log('PROOF other battle unchanged');
        }
        const locks = phaseEvents.filter((e) => e.type === 'movement_locked');
        expect(locks).toHaveLength(6);
        expect(new Set(locks.map((e) => e.actorId)).size).toBe(6);
        expect(seats(match.matchId)).toEqual(original);
        console.log(
          'PROOF phase complete, six unique activations',
          locks.map((e) => [e.actorId, e.id]),
        );
        return;
      }
    }
    expect(fullBattle).toBe(true);
  }
  const rows = record();
  expect(rows.at(-1)?.type).toBe('game_ended');
  await expect(join).toContainText('in your Replay Library', {
    timeout: 30000,
  });
  expect(events('a', match.matchId)).toEqual(rows);
  const initiatives = rows.filter(
    (e) => e.type === 'initiative_rolled' || e.type === 'initiative_order_set',
  );
  expect(initiatives).toHaveLength(rows.at(-1)!.turn * 2);
  for (let i = 0; i < initiatives.length; i += 2) {
    const turn = i / 2 + 1;
    const roll = initiatives[i];
    expect(roll).toMatchObject({ type: 'initiative_rolled', turn });
    const winner = roll.payload.winner;
    expect(initiatives[i + 1]).toMatchObject({
      type: 'initiative_order_set',
      turn,
      payload: { winner, firstMover: winner },
    });
    console.log(
      'PROOF initiative roll and Go first',
      turn,
      winner === 'opponent' ? 'phone' : 'Alpha',
    );
  }
  const results = await Promise.all(
    players.map(async (page) => {
      const status = battlePhase(page);
      return {
        round: await status.getByTestId('turn-number').locator('b').innerText(),
        phase: await status.getByTestId('phase-name').innerText(),
      };
    }),
  );
  checkResult(rows.at(-1)!, results, noAttacks);
  console.log('Matched', rows.length, 'events', results);
  if (hidden) {
    for (const page of [game, phone]) {
      await expect.poll(() => finalRecord.has(page)).toBe(true);
      expect(finalRecord.get(page)).toEqual(rows);
    }
    console.log('PROOF both guests received the complete final replay');
    return;
  }
  await verifySheets(players, rows, scenario === 'roster', combat);
}
run()
  .catch(async (error) => {
    console.error(error);
    for (const p of pages)
      console.error(
        await p
          .locator('body')
          .innerText({ timeout: 1000 })
          .then(
            (s) =>
              s
                .replace(/Code\s*[A-Z0-9]{4} [A-Z0-9]{4}/g, '[redacted]')
                .slice(-800),
            () => '(closed)',
          ),
      );
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled(browsers.map((b) => b.close()));
    process.exit(process.exitCode ?? 0);
  });
