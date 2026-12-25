/**
 * @jest-environment node
 *
 * Every player of a rewound battle is told where the game master went back
 * to: at once, on each later join, and after a restart of the server.
 */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { CrewBattle } from './coopUnitControl.test-helpers';

const PLAYERS = ['host', 'ally', 'guest', 'rival'];
const REWOUND_AT = '2026-12-22T00:00:00.000Z';

let battle: CrewBattle;

beforeEach(async () => {
  battle = await CrewBattle.open({ teams: true });
  jest.useRealTimers();
});
afterEach(() => battle.dispose());

type Start = Extract<IServerMessage, { kind: 'ReplayStart' }>;

/** The newest replay a player was sent, on the connection they have now. */
const startOf = (playerId: string): Start =>
  battle.sockets
    .get(playerId)!
    .frames.filter((frame) => frame.kind === 'ReplayStart')
    .at(-1) as Start;

const told = () => PLAYERS.map((playerId) => startOf(playerId).wentBackTo);

/** Plays on, and goes back to where the battle stands now. */
async function rewindPastTwoPhases() {
  const { events } = battle.host.getSessionForTests();
  const { sequence, turn, phase } = events.at(-1)!;
  await battle.nextPhase('host');
  await battle.nextPhase('host');
  await battle.rewindTo(sequence);
  return { turn, phase, at: REWOUND_AT };
}

it('tells both sides the same, at once and when they come back', async () => {
  expect(told()).toEqual(PLAYERS.map(() => undefined));
  await battle.nextPhase('host');
  const point = await rewindPastTwoPhases();
  expect(told()).toEqual(PLAYERS.map(() => point));
  // Nothing in the frame says whose view changed.
  const shapes = PLAYERS.map((playerId) => Object.keys(startOf(playerId)));
  expect(new Set(shapes.map(String)).size).toBe(1);

  await battle.nextPhase('host');
  await battle.join('rival');
  expect(startOf('rival').wentBackTo).toEqual(point);
});

it('still tells it after a restart, and names the newest rewind', async () => {
  await rewindPastTwoPhases();
  await battle.nextPhase('host');
  const point = await rewindPastTwoPhases();
  await battle.nextPhase('host');
  await battle.restartByBootSweep();
  for (const playerId of PLAYERS) await battle.join(playerId);
  expect(told()).toEqual(PLAYERS.map(() => point));
});
