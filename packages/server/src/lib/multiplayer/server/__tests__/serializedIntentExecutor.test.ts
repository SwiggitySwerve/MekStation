/**
 * Umbrella 4.1 - one serialized executor per match.
 *
 * `Per-Session Command Execution Is Serialized`: accepted-intent
 * evaluation and commit run through one queue per match, while
 * unrelated sessions progress independently. The observable is a command
 * batch append parked on a gate: without the executor, a second intent's
 * work interleaves inside the first's append window; with it, every trace
 * entry of intent B follows intent A's completion.
 */

import type { IIntent } from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameSide, type IGameUnit } from '@/types/gameplay';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';

const ADVANCE: IIntent = {
  kind: 'Intent',
  matchId: 'match-serial',
  ts: new Date().toISOString(),
  playerId: 'p1',
  intent: { kind: 'AdvancePhase' },
};

/**
 * Holds every command batch appended from now on until `open` is called, and
 * traces each batch's first sequence as its append starts and ends.
 */
function gateAppends(store: InMemoryMatchStore) {
  const append = store.appendCommandBatch.bind(store);
  const trace: string[] = [];
  let open = (): void => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  let reach = (): void => {};
  const parked = new Promise<void>((resolve) => {
    reach = resolve;
  });
  jest
    .spyOn(store, 'appendCommandBatch')
    .mockImplementation(async (matchId, batch) => {
      trace.push(`append:start:${batch.events[0]?.sequence}`);
      reach();
      await opened;
      const result = await append(matchId, batch);
      trace.push(`append:end:${batch.events[0]?.sequence}`);
      return result;
    });
  return { trace, parked, open };
}

function roster(): IGameUnit[] {
  return [
    {
      id: 'ser-player',
      name: 'ser-player',
      side: GameSide.Player,
      unitRef: 'ser-player',
      pilotRef: 'ser-player-pilot',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: 'ser-opponent',
      name: 'ser-opponent',
      side: GameSide.Opponent,
      unitRef: 'ser-opponent',
      pilotRef: 'ser-opponent-pilot',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

async function makeHost(
  matchId: string,
  store: InMemoryMatchStore,
  playerIds: readonly string[] = ['p1'],
) {
  const now = new Date().toISOString();
  await store.createMatch({
    matchId,
    hostPlayerId: 'p1',
    playerIds: [...playerIds],
    sideAssignments: playerIds.map((playerId, index) => ({
      playerId,
      side: index === 0 ? 'player' : 'opponent',
    })),
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
  });
  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: roster(),
  });
  await host.whenOpeningSaved();
  return host;
}

describe('serialized intent executor (umbrella 4.1)', () => {
  it('a second intent runs only after the first completes', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const host = await makeHost('match-serial', store);
    const gate = gateAppends(store);

    const first = host.handleIntent({ ...ADVANCE, intentId: 'serial-a' });
    await gate.parked;
    const second = host.handleIntent({ ...ADVANCE, intentId: 'serial-b' });
    // Give the second intent every chance to interleave into A's window.
    await new Promise((resolve) => setTimeout(resolve, 50));

    const parked = [...gate.trace];
    gate.open();
    await Promise.all([first, second]);

    // Falsification: bypass the executor chain in handleIntent and the
    // parked snapshot grows a second append:start while A is gated.
    expect(
      parked.filter((line) => line.startsWith('append:start')),
    ).toHaveLength(1);
    // Full trace: strictly A's append closed before B's opened.
    const firstEnd = gate.trace.indexOf(parked[0]!.replace('start', 'end'));
    const secondStart = gate.trace.findIndex(
      (line, index) =>
        index > 0 && line.startsWith('append:start') && index > firstEnd,
    );
    expect(firstEnd).toBeGreaterThanOrEqual(0);
    expect(secondStart).toBeGreaterThan(firstEnd);
  });

  it('concurrent P1/P2 intents form deterministic non-interleaved batches', async () => {
    // Umbrella 4.3's core: two DIFFERENT players submit legal intents
    // concurrently; the executor establishes one order and neither
    // batch's store writes interleave with the other's.
    const store = new InMemoryMatchStore({ quiet: true });
    const host = await makeHost('match-p1p2', store, ['p1', 'p2']);
    const gate = gateAppends(store);

    const one = host.handleIntent({
      ...ADVANCE,
      matchId: 'match-p1p2',
      playerId: 'p1',
      intentId: 'p1-advance',
    });
    await gate.parked;
    const two = host.handleIntent({
      ...ADVANCE,
      matchId: 'match-p1p2',
      playerId: 'p2',
      intentId: 'p2-advance',
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const parked = [...gate.trace];
    gate.open();
    await Promise.all([one, two]);

    // Falsification: remove the executor chain and P2's append opens
    // inside P1's gated window.
    expect(
      parked.filter((line) => line.startsWith('append:start')),
    ).toHaveLength(1);
    // Deterministic non-interleaved order BETWEEN commands: each command
    // appends a contiguous ascending block, so cross-command interleave
    // shows up as a descending pair of start sequences (a later command's
    // higher sequence opening while an earlier one still has lower
    // sequences pending). Within-command overlap is legitimate.
    const starts = gate.trace
      .filter((line) => line.startsWith('append:start:'))
      .map((line) => Number(line.slice('append:start:'.length)));
    expect(starts.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < starts.length; i += 1) {
      expect(starts[i]).toBeGreaterThan(starts[i - 1]);
    }
  });

  it('a slow command in one match does not park another match', async () => {
    const slowStore = new InMemoryMatchStore({ quiet: true });
    const fastStore = new InMemoryMatchStore({ quiet: true });
    const slowHost = await makeHost('match-slow', slowStore);
    const fastHost = await makeHost('match-fast', fastStore);

    const gate = gateAppends(slowStore);
    const slow = slowHost.handleIntent({
      ...ADVANCE,
      matchId: 'match-slow',
      intentId: 'slow-a',
    });
    await gate.parked;

    // The unrelated session completes while the slow one is parked.
    const fast = await fastHost.handleIntent({
      ...ADVANCE,
      matchId: 'match-fast',
      intentId: 'fast-a',
    });
    expect(fast.some((frame) => frame.kind === 'Event')).toBe(true);

    gate.open();
    await slow;
  });
});
