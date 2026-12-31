/**
 * What a sandbox battle puts back at the start of a turn, and when a unit
 * counts as lost. Each goes through the game master corrections, so the log
 * replays to the same state.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  gmEquipmentCorrection,
  offeredHits,
} from '@/utils/gameplay/gmEquipmentCorrection';

import type { InteractiveSession } from '../InteractiveSession';

import { lostUnit, putBack } from '../sandboxResets';
import { catalogBattle, changeUnit } from './catalogBattle';
import { recordHit } from './recordHit';

jest.mock('@/utils/gameplay/gmEquipmentCorrection', () => {
  const real = jest.requireActual('@/utils/gameplay/gmEquipmentCorrection');
  return { ...real, offeredHits: jest.fn(real.offeredHits) };
});

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const NONE = { damage: false, heat: false, ammo: false };
const ALL = { damage: true, heat: true, ammo: true };

const target = (session: InteractiveSession): IUnitGameState =>
  session.getSession().currentState.units.target;

const firstBin = (session: InteractiveSession) =>
  Object.values(target(session).ammoState ?? {})[0];

/** An Atlas with damaged armor, a lost arm, heat 12 and an emptied bin. */
function hurtAtlas() {
  const { session } = catalogBattle(ATLAS, 3);
  const built = target(session);
  const damage = (location: string, armor: number, structure: number) =>
    session.applyGmCorrection({
      family: 'damage',
      unitId: 'target',
      location,
      armor,
      structure,
    });
  damage('center_torso', 1, 3);
  damage('left_arm', 0, 0);
  session.applyGmCorrection({ family: 'heat', unitId: 'target', heat: 12 });
  const { binId } = firstBin(session);
  session.applyGmCorrection({
    family: 'ammo',
    unitId: 'target',
    binId,
    remainingRounds: 0,
  });
  return { session, built };
}

const expectReplayed = (session: InteractiveSession) => {
  const { id, events } = session.getSession();
  // The test battle places its units without events, so only what a reset
  // touches is compared.
  const touched = (unit: IUnitGameState) => ({
    ...read(unit),
    componentDamage: unit.componentDamage,
    criticalSlotManifest: unit.criticalSlotManifest,
  });
  expect(touched(deriveState(id, events).units.target)).toEqual(
    touched(target(session)),
  );
};

/**
 * What each switch is about. A correction of a torso also writes its structure
 * under the rear location, which a new unit does not have.
 */
const read = (unit: IUnitGameState) => ({
  damage: {
    armor: unit.armor,
    structure: Object.fromEntries(
      Object.entries(unit.structure).filter(([at]) => !at.endsWith('_rear')),
    ),
    destroyedLocations: unit.destroyedLocations,
  },
  heat: unit.heat,
  ammo: Object.values(unit.ammoState ?? {}).map((bin) => bin.remainingRounds),
});

it('puts a damaged BattleMech back as built, cool and reloaded', () => {
  const { session, built } = hurtAtlas();
  putBack(session, ALL);
  expect(read(target(session))).toEqual(read(built));
  expectReplayed(session);
});

it.each(['damage', 'heat', 'ammo'] as const)(
  'with only %s on, leaves the other two as they are',
  (only) => {
    const { session, built } = hurtAtlas();
    const hurt = read(target(session));
    putBack(session, { ...NONE, [only]: true });
    expect(read(target(session))).toEqual({
      ...hurt,
      [only]: read(built)[only],
    });
  },
);

it('records nothing with everything off, or on a whole unit', () => {
  const { session } = catalogBattle(ATLAS, 3);
  const before = session.getSession().events.length;
  putBack(session, ALL);
  expect(session.getSession().events).toHaveLength(before);
});

it('takes back the critical hits of a BattleMech', () => {
  const { session } = catalogBattle(ATLAS, 3);
  const whole = target(session);
  recordHit(session, 'left_arm', 5);
  recordHit(session, 'right_arm', 5);
  putBack(session, ALL);
  expect(target(session).componentDamage?.weaponsDestroyed).toEqual([]);
  expect(target(session).criticalSlotManifest).toEqual(
    whole.criticalSlotManifest,
  );
  expect(offeredHits(session.getSession())).toEqual([]);
  expectReplayed(session);
});

it('keeps a lost side torso and its arm, and still puts the rest back', () => {
  const { session, built } = hurtAtlas();
  const bins = Object.values(target(session).ammoState ?? {});
  const right = bins.find((bin) => bin.location === 'right_torso')!;
  session.applyGmCorrection({
    family: 'ammo',
    unitId: 'target',
    binId: right.binId,
    remainingRounds: 0,
  });
  // A correction can neither destroy nor restore a side torso.
  changeUnit(session, 'target', (unit) => ({
    destroyedLocations: [...unit.destroyedLocations, 'left_torso'],
    structure: { ...unit.structure, left_torso: 0 },
    armor: { ...unit.armor, left_torso: 0, right_leg: 0 },
  }));
  putBack(session, ALL);
  const after = target(session);
  expect(after.destroyedLocations).toContain('left_torso');
  expect(after.destroyedLocations).toContain('left_arm');
  expect(after.armor.center_torso).toBe(built.armor.center_torso);
  expect(after.armor.right_leg).toBe(built.armor.right_leg);
  expect(after.heat).toBe(0);
  // The emptied bin went with the torso; the one in the other torso is full.
  expect(after.ammoState?.[firstBin(session).binId]).toMatchObject({
    location: 'left_torso',
    remainingRounds: 0,
  });
  expect(after.ammoState?.[right.binId].remainingRounds).toBe(right.maxRounds);
});

it.each([
  ['a vehicle', "vehicles/Manticore Heavy Tank 'The Ballista'", 'Front', 1, 1],
  ['an aerospace fighter', 'aerospace/Ahab AHB-443', 'nose', 0, 1],
  ['a platoon', 'infantry/foot-platoon-rifle', 'platoon', 0, 10],
  [
    'battle armor',
    'battlearmor/Elemental Battle Armor [Laser](Sqd5)',
    'trooper_2',
    0,
    0,
  ],
  ['a ProtoMech', 'protomechs/Centaur', 'Left Arm', 0, 0],
])('puts the damage of %s back', (_, file, location, armor, structure) => {
  const { session } = catalogBattle(ATLAS, 3, file);
  const built = target(session);
  session.applyGmCorrection({
    family: 'damage',
    unitId: 'target',
    location,
    armor,
    structure,
  });
  expect(read(target(session)).damage).not.toEqual(read(built).damage);
  putBack(session, ALL);
  expect(read(target(session)).damage).toEqual(read(built).damage);
  expectReplayed(session);
});

describe('a lost unit', () => {
  const gone = (change: Partial<IUnitGameState>) => {
    const { session } = catalogBattle(ATLAS, 3);
    changeUnit(session, 'target', () => change);
    return session.getSession();
  };

  it.each([
    ['destroyed', { destroyed: true }],
    ['ejected', { hasEjected: true }],
    ['ejected and then destroyed', { hasEjected: true, destroyed: true }],
  ])('is one that was %s', (_, change) => {
    expect(lostUnit(gone(change), new Set())).toBe('target');
    expect(lostUnit(gone(change), new Set(['target']))).toBeUndefined();
  });

  it.each([
    ['is on the field', {}],
    ['retreated', { hasRetreated: true }],
    ['was captured', { hasRetreated: true, capturedBy: 'attacker' }],
  ])('is not one that %s', (_, change) => {
    expect(lostUnit(gone(change), new Set())).toBeUndefined();
  });

  it('is left as it is', () => {
    const { session } = hurtAtlas();
    changeUnit(session, 'target', () => ({ destroyed: true }));
    const before = session.getSession().events.length;
    putBack(session, ALL);
    expect(
      session
        .getSession()
        .events.slice(before)
        .filter((e) => e.type === GameEventType.GmCorrectionApplied),
    ).toEqual([]);
  });
});

it('refills every bin, not only the first', () => {
  const { session, built } = hurtAtlas();
  const bins = Object.keys(target(session).ammoState ?? {});
  expect(bins.length).toBeGreaterThan(1);
  for (const binId of bins)
    session.applyGmCorrection({
      family: 'ammo',
      unitId: 'target',
      binId,
      remainingRounds: 1,
    });
  putBack(session, { ...NONE, ammo: true });
  expect(read(target(session)).ammo).toEqual(read(built).ammo);
});

it.each([0, 2])(
  'reads the list of hits once, with %i hits to take back',
  (n) => {
    const { session } = hurtAtlas();
    if (n) {
      recordHit(session, 'right_arm', 5);
      recordHit(session, 'right_arm', 4);
    }
    jest.mocked(offeredHits).mockClear();
    putBack(session, ALL);
    expect(offeredHits).toHaveBeenCalledTimes(1);
  },
);

/** Every unit's hits, asked about one unit at a time, as before. */
function takeEveryHitBack(battle: InteractiveSession) {
  for (const unitId of Object.keys(battle.getSession().currentState.units)) {
    const one = () =>
      offeredHits(battle.getSession()).some((hit) => {
        if (hit.unitId !== unitId) return false;
        const worked = gmEquipmentCorrection(
          battle.getSession(),
          hit.hitSequence,
        );
        if (
          !('correction' in worked) ||
          battle.getGmCorrectionRefusal(worked.correction)
        )
          return false;
        battle.applyGmCorrection(worked.correction);
        return true;
      });
    while (one());
  }
}

it.each([
  [['left_arm'], [5]],
  [
    ['right_arm', 'left_arm'],
    [5, 4],
  ],
  [
    ['center_torso', 'left_leg', 'right_torso'],
    [3, 2, 1],
  ],
  // Two gyro hits: the earlier one is free only after the later one.
  [
    ['center_torso', 'center_torso'],
    [3, 4],
  ],
])('takes back the same hits in the same order (%s)', (places, slots) => {
  const corrections = (undo: (battle: InteractiveSession) => void) => {
    const { session } = catalogBattle(ATLAS, 3);
    places.forEach((place, i) => recordHit(session, place, slots[i]!));
    const before = session.getSession().events.length;
    undo(session);
    return session
      .getSession()
      .events.slice(before)
      .map(({ type, payload }) => ({ type, payload }));
  };
  const hits = corrections(takeEveryHitBack);
  expect(hits.length).toBeGreaterThan(0);
  const all = corrections((battle) => putBack(battle, ALL));
  expect(all.slice(all.length - hits.length)).toEqual(hits);
});

it('restores a burning unit and leaves it burning', () => {
  const { session, built } = hurtAtlas();
  changeUnit(session, 'target', () => ({ infernoBurning: true }));
  putBack(session, ALL);
  expect(read(target(session))).toEqual(read(built));
  expect(target(session).infernoBurning).toBe(true);
});

it('neither restores nor counts a unit that is carried aboard another', () => {
  const { session } = hurtAtlas();
  const carried = {
    carrierId: 'target',
    room: 0,
    space: 1,
    unit: { ...target(session), id: 'rider' },
  };
  const held = session as unknown as { session: { currentState: object } };
  held.session.currentState = {
    ...held.session.currentState,
    passengers: { rider: carried },
  };
  // Stamps the edited state, so that it is not folded from the log again.
  changeUnit(session, 'target', () => ({}));
  expect(lostUnit(session.getSession(), new Set())).toBeUndefined();
  putBack(session, ALL);
  expect(session.getSession().currentState.passengers?.rider).toEqual(carried);
});
