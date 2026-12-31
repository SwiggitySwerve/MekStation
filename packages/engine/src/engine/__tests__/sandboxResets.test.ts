/**
 * What a sandbox battle puts back at the start of a turn, and when a unit
 * counts as lost. Each goes through the game master corrections, so the log
 * replays to the same state.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { offeredHits } from '@/utils/gameplay/gmEquipmentCorrection';

import type { InteractiveSession } from '../InteractiveSession';

import { lostUnit, putBack } from '../sandboxResets';
import { catalogBattle, changeUnit } from './catalogBattle';
import { recordHit } from './recordHit';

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
