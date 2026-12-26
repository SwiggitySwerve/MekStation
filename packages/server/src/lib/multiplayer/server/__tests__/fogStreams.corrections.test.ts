/** What each side is told when a host who only watches corrects a hidden battle. */
import type { InMemoryMatchStore } from '@/lib/multiplayer/server/InMemoryMatchStore';
import type {
  IGameEvent,
  IGameSession,
  IGmCorrectionAppliedPayload,
} from '@/types/gameplay';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { hostedFogBattle } from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { Facing, GameEventType, GameSide } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { gmAttackCorrection } from '@/utils/gameplay/gmAttackCorrection';
import { gmEquipmentCorrection } from '@/utils/gameplay/gmEquipmentCorrection';

import {
  battleOf,
  BLUE,
  delivered,
  EYES,
  frameOf,
  GREEN,
  hostOf,
  join,
  ledByWatcher,
  MASTER,
  MATCH,
  ordered,
  orderFrom,
  RED,
  storeWith,
  type IRecordedSocket,
} from './fogStreams.test-helpers';

type Correction = IGmCorrectionAppliedPayload;

/** As a page sends it: one value, or two under one order. */
const order = (correction: Correction | readonly Correction[]) =>
  ({ kind: 'GmCorrection', correction }) as IIntent['intent'];

const BIN = 'the-bin';
const OBJECTIVE = {
  id: 'the-objective',
  hexKey: '0,0',
  objectiveType: 'capture',
  owningSide: 'neutral',
  controlSide: 'neutral',
  controlRule: 'sole-occupancy',
  holdTurnsRequired: 3,
  holdProgress: 0,
};

/** The recording with a bin on every unit and an objective on the map. */
function equipped(record: readonly IGameEvent[]): readonly IGameEvent[] {
  const [opening, ...rest] = record;
  const payload = opening!.payload as unknown as {
    readonly units: readonly object[];
  };
  const bin = {
    binId: BIN,
    weaponType: 'AC/10',
    location: 'right_torso',
    maxRounds: 10,
    damagePerRound: 10,
    isExplosive: true,
  };
  const loaded = {
    ...payload,
    units: payload.units.map((unit) => ({ ...unit, ammoConstruction: [bin] })),
    objectives: { [OBJECTIVE.id]: OBJECTIVE },
  };
  return [{ ...opening!, payload: loaded } as unknown as IGameEvent, ...rest];
}

const TWO = equipped(hostedFogBattle(MATCH));
const three = battleOf(3);
const THREE = equipped(three.record);

const sessionOf = (events: readonly IGameEvent[]): IGameSession =>
  hydrateGameSessionFromEvents(MATCH, events);

/** A shot that is made to miss, or the hit on a laser that is taken back. */
function worked(
  answer: { readonly correction: Correction } | { readonly refusal: string },
): Correction {
  if ('refusal' in answer) throw new Error(answer.refusal);
  return answer.correction;
}

const firstShotMissed = (events: readonly IGameEvent[]): Correction => {
  const shot = events.find(({ type }) => type === GameEventType.AttackResolved);
  return worked(
    gmAttackCorrection(sessionOf(events), {
      attackSequence: shot!.sequence,
      hit: false,
    }),
  );
};

/** Red-2 lost a laser to a critical hit, as the last thing that happened. */
function withLostLaser(events: readonly IGameEvent[]): readonly IGameEvent[] {
  const last = events.at(-1)!;
  return [
    ...events,
    {
      ...last,
      id: 'lost-laser',
      sequence: last.sequence + 1,
      type: GameEventType.CriticalHitResolved,
      payload: {
        unitId: 'red-2',
        location: 'left_arm',
        slotIndex: 4,
        componentType: 'weapon',
        componentName: 'Medium Laser',
        effect: 'weapon_destroyed',
        destroyed: true,
      },
    } as unknown as IGameEvent,
  ];
}

const laserBack = (events: readonly IGameEvent[]): Correction =>
  worked(gmEquipmentCorrection(sessionOf(events), events.at(-1)!.sequence));

const heat = (unitId: string): Correction => ({
  family: 'heat',
  unitId,
  heat: 17,
});
const damage = (unitId: string): Correction => ({
  family: 'damage',
  unitId,
  location: 'right_arm',
  armor: 3,
  structure: 4,
});
const ammo = (unitId: string): Correction => ({
  family: 'ammo',
  unitId,
  binId: BIN,
  remainingRounds: 7,
});
const place = (unitId: string, q: number, r: number): Correction => ({
  family: 'position-facing',
  unitId,
  position: { q, r },
  facing: Facing.North,
  secondaryFacing: Facing.Northeast,
});

async function storeOf(
  events: readonly IGameEvent[],
): Promise<InMemoryMatchStore> {
  const sides = new Set(
    Object.values(sessionOf(events).currentState.units).map(({ side }) => side),
  );
  return sides.size === 2
    ? storeWith(events)
    : storeWith(events, 'active', three.seating);
}

const playersOf = (events: readonly IGameEvent[]): readonly string[] => [
  BLUE,
  RED,
  ...(sessionOf(events).currentState.units['green-1'] ? [GREEN] : []),
  EYES,
  MASTER,
];

async function corrected(
  events: readonly IGameEvent[],
  correction: Correction,
) {
  const store = await storeOf(events);
  await ledByWatcher(store);
  const given = await ordered(store, playersOf(events), order(correction));
  expect(given.answer.filter(({ kind }) => kind === 'Error')).toEqual([]);
  return { store, ...given };
}

const shownTo = (news: IRecordedSocket): readonly unknown[] =>
  delivered(news).flatMap((item) =>
    (frameOf(item).events as readonly IGameEvent[]).map(
      ({ payload }) => payload,
    ),
  );

/** All of it, only that it was this unit, or nothing at all. */
const ALL = 'all';
const THAT = 'that';
const NOTHING = 'nothing';
type Told = typeof ALL | typeof THAT | typeof NOTHING | object;

/** Red-2 is a contact for blue, red-1 is out of sight. */
const CONTACT = TWO.slice(0, 40);
/** Blue knows red-2 roughly; blue-1 has just fired its first laser at it. */
const ROUGH = TWO.slice(0, 57);
/** Blue knows red-2 exactly; red-1 is still out of sight. */
const EXACT = TWO.slice(0, 67);
/** Blue sees red-1 and green sees nobody, so watchers know of nobody. */
const ONE_OF_THREE = THREE.slice(0, 50);
/** Everybody sees red-1 as a contact. */
const ALL_OF_THREE = THREE.slice(0, 52);
/** Everybody knows all units exactly, but nobody has seen green-1. */
const LATE_THREE = THREE.slice(0, 90);
/** A phase that nobody has acted in. */
const FRESH_PHASE = THREE.slice(0, 57);

const missed = firstShotMissed(ROUGH) as Extract<
  Correction,
  { family: 'attack' }
>;
const { attackSequence: _shot, ...missKnown } = missed;
const LASER_LOST = withLostLaser(EXACT);
const restored = laserBack(LASER_LOST) as Extract<
  Correction,
  { family: 'equipment' }
>;
const { hitSequence: _hit, ...restoredKnown } = restored;
const ROUGH_LASER_LOST = withLostLaser(ROUGH);
const roughlyRestored = laserBack(ROUGH_LASER_LOST) as typeof restored;
const { hitSequence: _roughHit, ...roughlyRestoredKnown } = roughlyRestored;

const CASES: readonly (readonly [
  string,
  readonly IGameEvent[],
  Correction,
  Readonly<Record<string, Told>>,
])[] = [
  [
    'heat of a contact',
    CONTACT,
    heat('red-2'),
    { [RED]: ALL, [BLUE]: THAT, [EYES]: THAT },
  ],
  [
    'heat of a unit out of sight',
    CONTACT,
    heat('red-1'),
    { [RED]: ALL, [BLUE]: NOTHING, [EYES]: NOTHING },
  ],
  [
    'heat of a unit known exactly',
    EXACT,
    heat('red-2'),
    { [RED]: ALL, [BLUE]: ALL, [EYES]: ALL },
  ],
  [
    'damage of a contact',
    CONTACT,
    damage('red-2'),
    { [RED]: ALL, [BLUE]: THAT, [EYES]: THAT },
  ],
  [
    'damage of a unit known exactly',
    EXACT,
    damage('red-2'),
    { [RED]: ALL, [BLUE]: ALL, [EYES]: ALL },
  ],
  [
    'damage of a unit out of sight',
    EXACT,
    damage('red-1'),
    { [RED]: ALL, [BLUE]: NOTHING, [EYES]: NOTHING },
  ],
  [
    'ammunition of a contact',
    CONTACT,
    ammo('red-2'),
    { [RED]: ALL, [BLUE]: THAT, [EYES]: THAT },
  ],
  [
    'ammunition of a unit known exactly',
    EXACT,
    ammo('red-2'),
    { [RED]: ALL, [BLUE]: ALL, [EYES]: ALL },
  ],
  [
    'ammunition of a unit out of sight',
    EXACT,
    ammo('red-1'),
    { [RED]: ALL, [BLUE]: NOTHING, [EYES]: NOTHING },
  ],
  [
    'an attack on a unit known roughly',
    ROUGH,
    missed,
    {
      [RED]: missKnown,
      [BLUE]: {
        family: 'attack',
        unitId: 'red-2',
        attackerId: 'blue-1',
        weaponId: missed.weaponId,
      },
      [EYES]: {
        family: 'attack',
        unitId: 'red-2',
        attackerId: 'blue-1',
        weaponId: missed.weaponId,
      },
    },
  ],
  [
    'a critical hit on a unit known roughly',
    ROUGH_LASER_LOST,
    roughlyRestored,
    { [RED]: roughlyRestoredKnown, [BLUE]: THAT, [EYES]: THAT },
  ],
  [
    'a critical hit on a unit known exactly',
    LASER_LOST,
    restored,
    { [RED]: restoredKnown, [BLUE]: restoredKnown, [EYES]: restoredKnown },
  ],
  [
    'heat of a unit that one of three sides sees',
    ONE_OF_THREE,
    heat('red-1'),
    { [RED]: ALL, [BLUE]: THAT, [GREEN]: NOTHING, [EYES]: NOTHING },
  ],
  [
    'damage of a unit that all of three sides see',
    ALL_OF_THREE,
    damage('red-1'),
    { [RED]: ALL, [BLUE]: THAT, [GREEN]: THAT, [EYES]: THAT },
  ],
  [
    'ammunition of a unit that two of three sides know exactly',
    LATE_THREE,
    ammo('red-1'),
    { [RED]: ALL, [BLUE]: ALL, [GREEN]: ALL, [EYES]: ALL },
  ],
  [
    'heat of a unit that none of three sides sees',
    LATE_THREE,
    heat('green-1'),
    { [GREEN]: ALL, [BLUE]: NOTHING, [RED]: NOTHING, [EYES]: NOTHING },
  ],
  [
    'the initiative',
    FRESH_PHASE,
    {
      family: 'initiative',
      winner: GameSide.Third,
      firstMover: GameSide.Opponent,
    },
    { [BLUE]: ALL, [RED]: ALL, [GREEN]: ALL, [EYES]: ALL },
  ],
  [
    'an objective',
    LATE_THREE,
    {
      family: 'objective',
      objectiveId: OBJECTIVE.id,
      controlSide: 'player',
      holdProgress: 2,
    },
    { [BLUE]: ALL, [RED]: ALL, [GREEN]: ALL, [EYES]: ALL },
  ],
];

describe('a correction in a battle with hidden information', () => {
  it.each(CASES)('tells each side of %s what it may know', async (...row) => {
    const [, events, correction, told] = row;
    const { store, host, news } = await corrected(events, correction);
    const that = {
      family: correction.family,
      ...('unitId' in correction && { unitId: correction.unitId }),
    };
    const words: Readonly<Record<string, unknown>> = {
      [ALL]: [correction],
      [THAT]: [that],
      [NOTHING]: [],
    };
    for (const [id, expected] of Object.entries(told)) {
      const got = news(id);
      expect([id, shownTo(got)]).toEqual([
        id,
        typeof expected === 'string' ? words[expected] : [expected],
      ]);
      // Not even a frame that carries nothing, which would give it away.
      if (expected === NOTHING) expect(got.sent).toEqual([]);
      // A page that knows only that something changed holds no new value.
      if (expected === THAT)
        expect(delivered(got).map((item) => frameOf(item).changes)).toEqual([
          [],
        ]);
      // The same after a reconnect and after a restart.
      const frames = delivered(got).map(frameOf);
      for (const again of [host, await hostOf(store)])
        expect(
          delivered(await join(again, id))
            .map(frameOf)
            .slice(-frames.length || Infinity),
        ).toEqual(frames);
    }
    expect(delivered(news(MASTER)).map(({ event }) => event.payload)).toEqual([
      expect.objectContaining(correction),
    ]);
  });

  it('says of two values under one order only that there were two', async () => {
    const store = await storeOf(CONTACT);
    await ledByWatcher(store);
    const { news } = await ordered(
      store,
      [BLUE, RED, MASTER],
      order([heat('red-2'), ammo('red-2')]),
    );
    expect(shownTo(news(RED))).toEqual([heat('red-2'), ammo('red-2')]);
    expect(shownTo(news(BLUE))).toEqual([
      { family: 'heat', unitId: 'red-2' },
      { family: 'ammo', unitId: 'red-2' },
    ]);
  });

  it('shows a unit that is put in sight, as a move there would', async () => {
    const move = place('red-1', -2, 0);
    const { news } = await corrected(CONTACT, move);
    const { secondaryFacing: _facing, ...seen } = move as Extract<
      Correction,
      { family: 'position-facing' }
    >;
    expect(shownTo(news(BLUE))).toEqual([
      seen,
      { unitId: 'red-1', detail: 'contact', bySight: true },
    ]);
    expect(shownTo(news(EYES))).toEqual([seen]);
    expect(shownTo(news(RED))).toEqual([move]);
    expect(news(BLUE).sent.join()).not.toContain('Design of red-1');
  });

  it('does not say where a unit went that is put out of sight', async () => {
    const { news } = await corrected(CONTACT, place('red-2', 3, -11));
    for (const id of [BLUE, EYES]) {
      const got = news(id);
      expect(shownTo(got)).toEqual([]);
      expect(got.sent).toHaveLength(1);
      expect(got.sent.join()).not.toContain('-11');
    }
    expect(shownTo(news(RED))).toHaveLength(1);
  });

  it('moves a unit for the side of three that sees where it stands', async () => {
    const { news } = await corrected(ONE_OF_THREE, place('red-1', -5, 1));
    expect(shownTo(news(BLUE))).toHaveLength(1);
    expect(shownTo(news(RED))).toHaveLength(1);
    for (const id of [GREEN, EYES]) expect(news(id).sent).toEqual([]);
  });

  it('shows a rescue to whoever saw the unit', async () => {
    const rescue = { family: 'rescue', unitId: 'red-2' } as const;
    const { news } = await corrected(CONTACT, rescue);
    for (const id of [RED, BLUE, EYES])
      expect(shownTo(news(id))).toEqual([rescue]);
  });

  it.each([
    [CONTACT, 'red-1', [BLUE, EYES]],
    [ONE_OF_THREE, 'red-2', [BLUE, GREEN, EYES]],
  ] as const)(
    'names no unit that is rescued out of sight (%#)',
    async (events, unitId, outside) => {
      const { news } = await corrected(events, { family: 'rescue', unitId });
      for (const id of outside) {
        expect(shownTo(news(id))).toEqual([]);
        expect(news(id).sent.join()).not.toContain(unitId);
      }
      expect(shownTo(news(RED))).toHaveLength(1);
    },
  );

  it('shows everybody everything when a rescue ends the battle', async () => {
    const { store, host } = await corrected(CONTACT, {
      family: 'rescue',
      unitId: 'red-1',
    });
    const sockets = await Promise.all(
      [BLUE, RED, EYES].map((id) => join(host, id)),
    );
    await orderFrom(
      host,
      MASTER,
      'the-last-rescue',
      order({ family: 'rescue', unitId: 'red-2' }),
    );
    const events = await store.getEvents(MATCH, 0);
    expect(events.at(-1)!.type).toBe(GameEventType.GameEnded);
    for (const socket of sockets)
      expect(
        (frameOf(delivered(socket).at(-1)!).record as IGameEvent[]).map(
          ({ id }) => id,
        ),
      ).toEqual(events.map(({ id }) => id));
  });
});

describe('who may correct a battle with hidden information', () => {
  const errorOf = (answer: readonly object[]) =>
    answer.find((frame) => 'reason' in frame) as { reason: string } | undefined;

  it.each([
    ['two', CONTACT],
    ['three', ONE_OF_THREE],
  ] as const)(
    'refuses players and watchers of %s sides, and tells nobody else',
    async (_sides, events) => {
      const store = await storeOf(events);
      await ledByWatcher(store);
      const everybody = playersOf(events);
      for (const id of everybody.filter((each) => each !== MASTER)) {
        const { answer, news } = await ordered(
          store,
          everybody,
          order(heat('red-1')),
          id,
        );
        expect(errorOf(answer)).toBeDefined();
        for (const other of everybody) expect(news(other).sent).toEqual([]);
      }
      expect(await store.getEvents(MATCH, 0)).toHaveLength(events.length);
    },
  );

  it('refuses a host who plays', async () => {
    const store = await storeOf(CONTACT);
    const { answer, news } = await ordered(
      store,
      [BLUE, RED, EYES],
      order(heat('red-1')),
      BLUE,
    );
    expect(errorOf(answer)?.reason).toBe(
      'A battle with hidden information takes no corrections.',
    );
    for (const id of [BLUE, RED, EYES]) expect(news(id).sent).toEqual([]);
  });

  it('tells a refusal that names a hidden thing only to the game master', async () => {
    const store = await storeOf(CONTACT);
    await ledByWatcher(store);
    const { answer, news } = await ordered(
      store,
      [BLUE, RED, EYES, MASTER],
      order(place('blue-1', -2, -2)),
    );
    expect(errorOf(answer)).toBeDefined();
    for (const id of [BLUE, RED, EYES]) expect(news(id).sent).toEqual([]);
    expect(await store.getEvents(MATCH, 0)).toHaveLength(CONTACT.length);
  });

  it.each(['takes a seat', 'is host no longer'])(
    'is over at once for a host who %s',
    async (change) => {
      const { store, host } = await corrected(CONTACT, heat('red-2'));
      const { seats, sideAssignments } = await store.getMatchMeta(MATCH);
      await store.updateMatchMeta(
        MATCH,
        change === 'takes a seat'
          ? {
              seats: seats!
                .filter(({ occupant }) => occupant?.playerId !== MASTER)
                .map((seat) =>
                  seat.occupant?.playerId === RED
                    ? {
                        ...seat,
                        occupant: { playerId: MASTER, displayName: MASTER },
                      }
                    : seat,
                ),
              sideAssignments: sideAssignments.map((each) =>
                each.playerId === RED ? { ...each, playerId: MASTER } : each,
              ),
            }
          : { hostPlayerId: BLUE },
      );
      const answer = await orderFrom(
        host,
        MASTER,
        'too-late',
        order(heat('red-1')),
      );
      expect(errorOf(answer)).toBeDefined();
      expect(await store.getEvents(MATCH, 0)).toHaveLength(CONTACT.length + 1);
    },
  );
});
