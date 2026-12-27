/**
 * The command-to-event mapping and post-state digest, locked before the
 * engine/host boundary is refactored (adopt-combat-event-journal-authority
 * task 2.1; design D4 risk "decision extraction changes engine behavior").
 *
 * PR 2 of that change pulls a decision seam out of the host so a command
 * produces an ordered event batch WITHOUT advancing the live engine.
 * That refactor is only safe if there is something to compare against
 * afterwards, and "the tests still pass" is not that comparison — most
 * of the suite would pass equally against a command that produced the
 * right events in the wrong order, or the right state by a different
 * route.
 *
 * So this pins two things per command: the exact ordered event
 * signature, and a digest of the post-state.
 *
 * The digest is over `currentState` — the DERIVED state, which is what a
 * command changes — and deliberately excludes `gameId`, which identifies
 * the session rather than describing it and would otherwise make the
 * digest vary per run. `updatedAt` is excluded for the same reason: it
 * is a clock reading, not an outcome.
 *
 * The digest was measured on a producer 2 opening. A producer 3 launch
 * records its rules and seed and seats the radius-4 roster on the board,
 * so the literal is asserted on a producer 2 control of the same launch,
 * and the launch must differ from it only in those approved fields.
 */

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IIntent, nowIso } from '@/types/multiplayer/Protocol';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { digestCommandPostState } from '../ServerMatchHostDecision';
import {
  digestLockRoster,
  expectOnlyApprovedLockDelta,
  producer2LockControl,
} from './commandDigestLock.test-helpers';

const MATCH_ID = 'match-digest-lock';

async function makeHost(): Promise<ServerMatchHost> {
  const store = new InMemoryMatchStore({ quiet: true });
  const now = '2026-06-30T12:00:00.000Z';
  await store.createMatch({
    matchId: MATCH_ID,
    hostPlayerId: 'host-player',
    playerIds: ['host-player', 'guest-player'],
    sideAssignments: [
      { playerId: 'host-player', side: 'player' },
      { playerId: 'guest-player', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
  });

  const host = ServerMatchHost.create(MATCH_ID, store, {
    mapRadius: 4,
    turnLimit: 5,
    // Seeded so the mapping is a property of the command, not of luck.
    random: new SeededRandom(42),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    // A unit on each side, so the match stays ACTIVE across the whole
    // command sequence.
    //
    // With an empty roster the engine ends the game on the first advance -
    // neither side has a surviving unit - and every later command is now
    // refused as `match-already-completed`. That would leave this harness
    // driving exactly one real command and asserting a literal about it,
    // which passes while proving nothing. A two-sided roster keeps the
    // sequence meaningful.
    gameUnits: digestLockRoster(),
    // The DICE seed, which is a different knob from `random` above and
    // is the one initiative actually consumes. Without it the host
    // builds a `CryptoDiceRoller` - correct for a real match, where the
    // server is the sole source of randomness and replay reads the
    // rolls it STAMPED rather than re-deriving them, but fatal to a
    // digest lock, which needs the same command to land the same way
    // twice.
    diceSeed: 42,
  });
  await Promise.resolve();
  await Promise.resolve();
  return host;
}

function intent(intentId: string, kind: string): IIntent {
  return {
    kind: 'Intent',
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId: 'host-player',
    intentId,
    intent: { kind },
  } as unknown as IIntent;
}

/** `sequence:type` per event, in order. The command-to-event lock. */
async function eventSignature(host: ServerMatchHost): Promise<string[]> {
  const events = await host.getEventsFromSeq(0);
  return events.map((event) => `${event.sequence}:${event.type}`);
}

/** Drives the same commands every time, so two runs are comparable. */
async function driveCommands(host: ServerMatchHost): Promise<void> {
  await host.handleIntent(intent('lock-1', 'AdvancePhase'));
  await host.handleIntent(intent('lock-2', 'AdvancePhase'));
  await host.handleIntent(intent('lock-3', 'AdvancePhase'));
}

describe('command-to-event and post-state digest lock', () => {
  it('locks the ordered event signature of the driven commands', async () => {
    const host = await makeHost();
    await driveCommands(host);

    // Written out rather than snapshotted on purpose. A snapshot can be
    // regenerated with `-u` and the change disappears into a file nobody
    // reads; a literal makes a behaviour change show up as a diff in the
    // test itself, which is the entire job of a lock.
    expect(await eventSignature(host)).toEqual([
      '0:game_created',
      '1:game_started',
      '2:initiative_rolled',
      '3:initiative_order_set',
      '4:phase_changed',
      '5:movement_locked',
      '6:movement_locked',
      '7:phase_changed',
      '8:attack_locked',
      '9:attack_locked',
      '10:attacks_revealed',
      '11:phase_changed',
    ]);
  });

  it('locks the post-state digest of the driven commands', async () => {
    const host = await makeHost();
    const opening = host.getSessionForTests().events.length;
    await driveCommands(host);
    const launch = host.getSessionForTests();
    const control = producer2LockControl(launch, opening, [
      'lock-1',
      'lock-2',
      'lock-3',
    ]);

    expect(digestCommandPostState(control)).toBe(
      '164f29962e280bee5b09130ed0ff5b37475df5a2afe4d267aca665e76c4b5262',
    );
    expectOnlyApprovedLockDelta(
      await host.getEventsFromSeq(0),
      launch,
      control,
    );
  });
});
