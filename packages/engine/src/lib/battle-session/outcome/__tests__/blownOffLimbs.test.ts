/** What an outcome says is left of a limb the battle took off. */
import { GameSide, type IGameSession } from '@/types/gameplay';
import {
  createDamageAppliedEvent,
  createLocationDestroyedEvent,
} from '@/utils/gameplay/gameEvents';
import { createGmCorrectionAppliedEvent } from '@/utils/gameplay/gameEvents/gmCorrection';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';

import { deriveUnitCombatDeltas } from '../combatOutcome';
import { config, PLAYER, units } from './combatOutcomeExits.test-helpers';

type Step = (session: IGameSession) => IGameSession;

const at = (session: IGameSession) => ({
  gameId: session.id,
  sequence: session.events.length,
  turn: session.currentState.turn,
  unitId: PLAYER,
});

/** The location with these points left; none destroys it. */
const hit =
  (location: string, armorRemaining: number, structureRemaining: number) =>
  (session: IGameSession) =>
    appendEvent(
      session,
      createDamageAppliedEvent({
        ...at(session),
        location,
        damage: 1,
        armorRemaining,
        structureRemaining,
        locationDestroyed: structureRemaining === 0,
      }),
    );

const lost =
  (location: string, how: { blownOff?: true; cascadedTo?: string } = {}) =>
  (session: IGameSession) =>
    appendEvent(
      session,
      createLocationDestroyedEvent({ ...at(session), location, ...how }),
    );

const blownOff: readonly Step[] = [
  hit('left_arm', 0, 0),
  lost('left_arm', { blownOff: true }),
];

/** Game master: the arm has 2 armor and 5 structure. */
const givenBack: Step = (session) =>
  appendEvent(
    session,
    createGmCorrectionAppliedEvent(session, {
      family: 'damage',
      unitId: PLAYER,
      location: 'left_arm',
      armor: 2,
      structure: 5,
    } as never),
  );

function armAfter(...steps: readonly Step[]) {
  const session = steps.reduce(
    (held, step) => step(held),
    startGame(
      createGameSession(
        config,
        units.map((unit) => ({
          ...unit,
          armorByLocation: { left_torso: 12, left_arm: 10 },
          structureByLocation: { left_torso: 12, left_arm: 8 },
        })),
      ),
      GameSide.Player,
    ),
  );
  const delta = deriveUnitCombatDeltas(session).find(
    ({ unitId }) => unitId === PLAYER,
  )!;
  return [
    delta.destroyedLocations.includes('left_arm') ? 'off' : 'on',
    delta.armorRemaining.left_arm,
    delta.internalsRemaining.left_arm,
  ];
}

it.each<[string, readonly Step[], (string | number)[]]>([
  ['blown off untouched', blownOff, ['off', 10, 8]],
  [
    'blown off after a hit',
    [hit('left_arm', 0, 6), ...blownOff],
    ['off', 0, 6],
  ],
  ['shot to nothing', [hit('left_arm', 0, 0), lost('left_arm')], ['off', 0, 0]],
  [
    'gone with its side torso',
    [
      hit('left_arm', 3, 8),
      hit('left_torso', 0, 0),
      lost('left_torso', { cascadedTo: 'left_arm' }),
      lost('left_arm'),
    ],
    ['off', 3, 8],
  ],
  ['given back by the game master', [...blownOff, givenBack], ['on', 2, 5]],
  [
    'given back and then shot to nothing',
    [...blownOff, givenBack, hit('left_arm', 0, 0), lost('left_arm')],
    ['off', 0, 0],
  ],
])('an arm %s', (_what, steps, left) => {
  expect(armAfter(...steps)).toEqual(left);
});
