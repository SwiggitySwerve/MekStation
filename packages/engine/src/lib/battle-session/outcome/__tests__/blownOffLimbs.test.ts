/** What an outcome says is left of a limb or head the battle took off. */
import { GameSide, type IGameSession } from '@/types/gameplay';
import {
  createCriticalHitResolvedEvent,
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

function deltaAfter(steps: readonly Step[]) {
  const session = steps.reduce(
    (held, step) => step(held),
    startGame(
      createGameSession(
        config,
        units.map((unit) => ({
          ...unit,
          armorByLocation: { left_torso: 12, left_arm: 10, head: 9 },
          structureByLocation: { left_torso: 12, left_arm: 8, head: 3 },
          ammoConstruction: ['left_arm', 'left_torso'].map((location) => ({
            binId: location,
            weaponType: 'SRM 6',
            location,
            maxRounds: 15,
            damagePerRound: 12,
            isExplosive: true,
          })),
        })),
      ),
      GameSide.Player,
    ),
  );
  return deriveUnitCombatDeltas(session).find(
    ({ unitId }) => unitId === PLAYER,
  )!;
}

function leftOf(location: string, steps: readonly Step[]) {
  const delta = deltaAfter(steps);
  return [
    delta.destroyedLocations.includes(location) ? 'off' : 'on',
    delta.armorRemaining[location],
    delta.internalsRemaining[location],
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
  expect(leftOf('left_arm', steps)).toEqual(left);
});

const slot =
  (
    slotIndex: number,
    name: string,
    ammoBinId?: string,
    flags?: { readonly missing: true },
  ) =>
  (session: IGameSession) =>
    appendEvent(
      session,
      createCriticalHitResolvedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        session.currentState.phase,
        PLAYER,
        'left_arm',
        slotIndex,
        'equipment',
        name,
        'equipment_destroyed',
        true,
        ammoBinId,
        undefined,
        undefined,
        flags,
      ),
    );

it('keeps what a hit broke before the arm came off', () => {
  const { criticalHits, destroyedComponents } = deltaAfter([
    hit('left_arm', 0, 6),
    slot(3, 'Hatchet'),
    hit('left_arm', 0, 5),
    slot(1, 'Guardian ECM Suite'),
    slot(2, 'TAG'),
    ...blownOff,
  ]);
  expect(criticalHits?.map(({ componentName }) => componentName)).toEqual([
    'Hatchet',
  ]);
  expect(destroyedComponents).toEqual(['Hatchet']);
});

it('keeps what the shot broke that also took the arm off', () => {
  const gone = { missing: true } as const;
  const { criticalHits, destroyedComponents, ammoRemaining } = deltaAfter([
    hit('left_arm', 0, 5),
    slot(3, 'Hatchet'),
    slot(4, 'SRM 6 Ammo', 'left_arm'),
    slot(1, 'Guardian ECM Suite', undefined, gone),
    slot(2, 'TAG', undefined, gone),
    ...blownOff,
  ]);
  expect(criticalHits?.map(({ componentName }) => componentName)).toEqual([
    'Hatchet',
    'SRM 6 Ammo',
  ]);
  expect(destroyedComponents).toEqual(['Hatchet', 'SRM 6 Ammo']);
  expect(ammoRemaining.left_arm).toBe(0);
});

it('keeps what a hit broke before the arm went with its side torso', () => {
  const { criticalHits, destroyedComponents } = deltaAfter([
    hit('left_arm', 0, 6),
    slot(3, 'Hatchet'),
    hit('left_torso', 0, 0),
    lost('left_torso', { cascadedTo: 'left_arm' }),
    lost('left_arm'),
  ]);
  expect(criticalHits?.map(({ componentName }) => componentName)).toEqual([
    'Hatchet',
  ]);
  expect(destroyedComponents).toEqual(['Hatchet']);
});

it.each<[string, readonly Step[], number, number]>([
  ['keeps its rounds when it was blown off', blownOff, 15, 15],
  [
    'keeps them when the bin was hit only as it came off',
    [hit('left_arm', 0, 5), slot(4, 'LRM Ammo', 'left_arm'), ...blownOff],
    15,
    15,
  ],
  [
    'has none left in a bin destroyed before it was blown off',
    [
      hit('left_arm', 0, 6),
      slot(4, 'LRM Ammo', 'left_arm'),
      hit('left_arm', 0, 5),
      ...blownOff,
    ],
    0,
    15,
  ],
  [
    'keeps them when it went with its side torso, which loses its own',
    [
      hit('left_torso', 0, 0),
      lost('left_torso', { cascadedTo: 'left_arm' }),
      lost('left_arm'),
    ],
    15,
    0,
  ],
  [
    'loses them when it was shot to nothing',
    [hit('left_arm', 0, 0), lost('left_arm')],
    0,
    15,
  ],
])('an arm %s', (_what, steps, arm, torso) => {
  expect(deltaAfter(steps).ammoRemaining).toEqual({
    left_arm: arm,
    left_torso: torso,
  });
});

it('a head blown off after a hit', () => {
  const steps = [
    hit('head', 4, 3),
    hit('head', 0, 0),
    lost('head', { blownOff: true }),
  ];
  expect(leftOf('head', steps)).toEqual(['off', 4, 3]);
});
