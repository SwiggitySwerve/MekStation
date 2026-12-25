/**
 * GM damage corrections on aircraft, platoons, battle armor and ProtoMechs:
 * where each keeps its armor and structure, what a correction may take and
 * give back, and that the next hit and a replay go on from it.
 */
import type { IGmCorrectionAppliedPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { correctableAttacks } from '@/utils/gameplay/gmAttackCorrection';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const FIGHTER = 'aerospace/Ahab AHB-443';
const PLATOON = 'infantry/foot-platoon-rifle';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const PROTO = 'protomechs/Centaur';

const target = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.target;

function correct(
  { session }: ICatalogBattle,
  location: string,
  armor: number,
  structure: number,
): void {
  session.applyGmCorrection({
    family: 'damage',
    unitId: 'target',
    location,
    armor,
    structure,
  });
}

function expectRefused(
  battle: ICatalogBattle,
  values: readonly [location: string, armor: number, structure: number],
  reason: RegExp,
): void {
  const before = battle.session.getSession().events.length;
  expect(() => correct(battle, ...values)).toThrow(reason);
  expect(battle.session.getSession().events).toHaveLength(before);
}

function expectReplayed({ session }: ICatalogBattle): void {
  const { id, events, currentState } = session.getSession();
  expect(deriveState(id, events).units.target).toEqual(
    currentState.units.target,
  );
}

const fire = (battle: ICatalogBattle, name: string, dice: readonly number[]) =>
  battle.fire(
    (battle.attacker.weapons ?? [])
      .map(({ id }) => id)
      .filter((id) => id.includes(name)),
    [6, 6, ...dice],
  ).events;

describe('an aircraft', () => {
  it('has one structural integrity behind every arc', () => {
    const battle = catalogBattle(ATLAS, 3, FIGHTER);
    const before = target(battle);
    const { si } = before.structure;
    correct(battle, 'leftWing', 2, si - 1);
    const after = target(battle);
    expect(after).toEqual({
      ...before,
      armor: { ...before.armor, leftWing: 2 },
      structure: { si: si - 1 },
      combatState: {
        kind: 'aero',
        state: {
          ...(before.combatState as { state: object }).state,
          armorByArc: { ...before.armor, leftWing: 2 },
          currentSI: si - 1,
        },
      },
    });
    correct(battle, 'nose', 0, si);
    expect(target(battle).structure).toEqual({ si });
    expectRefused(battle, ['nose', 0, si + 1], /integrity .* 1 to/);
    expectRefused(battle, ['nose', 0, 0], /does not destroy the unit/);
    expectRefused(battle, ['nose', 999, si], /Armor must be/);
    expectRefused(battle, ['left_arm', 0, 1], /no such location/);
  });
});

describe('a platoon', () => {
  it('has troopers for structure, and the next hit counts from them', () => {
    const battle = catalogBattle(ATLAS, 3, PLATOON);
    correct(battle, 'platoon', 0, 10);
    expect(target(battle)).toMatchObject({
      structure: { platoon: 10 },
      combatState: { state: { survivingTroopers: 10, destroyed: false } },
    });
    fire(battle, 'ac-20', []);
    expect(target(battle).structure.platoon).toBe(6);
    correct(battle, 'platoon', 0, 28);
    expect(target(battle)).toMatchObject({
      combatState: { state: { survivingTroopers: 28 } },
    });
    expectRefused(battle, ['platoon', 0, 29], /Troopers .* 1 to 28/);
    expectRefused(battle, ['platoon', 0, 0], /does not destroy the unit/);
    expectRefused(battle, ['platoon', 1, 28], /Armor must be/);
    expectReplayed(battle);
  });
});

describe('a squad', () => {
  it('loses a trooper and gets one back', () => {
    const battle = catalogBattle(ATLAS, 3, SQUAD);
    const whole = target(battle);
    fire(battle, 'ac-20', [4]);
    expect(target(battle).structure.trooper_4).toBe(0);
    correct(battle, 'trooper_4', 10, 1);
    expect(target(battle)).toMatchObject({
      armor: whole.armor,
      structure: whole.structure,
      combatState: whole.combatState,
      destroyedLocations: [],
    });
    correct(battle, 'trooper_2', 3, 1);
    correct(battle, 'trooper_1', 0, 0);
    const { combatState } = target(battle);
    expect(
      combatState?.kind === 'squad' &&
        combatState.state.troopers.map(({ alive, armorRemaining }) =>
          alive ? armorRemaining : 'dead',
        ),
    ).toEqual(['dead', 3, 10, 10, 10]);
    expectReplayed(battle);
  });

  it('keeps its last trooper', () => {
    const battle = catalogBattle(ATLAS, 3, SQUAD);
    for (const n of [1, 2, 3, 4]) correct(battle, `trooper_${n}`, 0, 0);
    expectRefused(battle, ['trooper_5', 0, 0], /last trooper/);
    expectRefused(battle, ['trooper_1', 0, 0], /differs/);
    expectRefused(battle, ['trooper_1', 1, 0], /no armor/);
    expect(target(battle).destroyed).toBe(false);
  });
});

describe('a ProtoMech', () => {
  it('loses an arm and gets it back, but keeps head and torso', () => {
    const battle = catalogBattle(ATLAS, 3, PROTO);
    const whole = target(battle);
    const { armor, structure } = whole;
    correct(battle, 'Left Arm', 0, 0);
    expect(target(battle).destroyedLocations).toEqual(['Left Arm']);
    expect(target(battle).destroyed).toBe(false);
    expect(target(battle).pilotWounds).toBe(0);
    correct(battle, 'Left Arm', armor['Left Arm'], structure['Left Arm']);
    expect(target(battle)).toMatchObject({
      armor,
      structure,
      destroyedLocations: [],
    });
    correct(battle, 'Torso', 1, 1);
    expect(target(battle).structure.Torso).toBe(1);
    for (const body of ['Torso', 'Head'])
      expectRefused(battle, [body, 0, 0], /only an arm, the legs or the main/);
    expectReplayed(battle);
  });
});

it.each([FIGHTER, PLATOON, SQUAD, PROTO])(
  'an attack on %s is still not corrected itself',
  (file) => {
    const battle = catalogBattle(ATLAS, 3, file);
    const events = battle.fire(
      (battle.attacker.weapons ?? []).map(({ id }) => id),
      [],
    ).events;
    expect(
      events.some(({ type }) => type === GameEventType.AttackResolved),
    ).toBe(true);
    expect(correctableAttacks(battle.session.getSession())).toEqual([]);
  },
);

it('takes a correction only as the battle records it', () => {
  const battle = catalogBattle(ATLAS, 3, SQUAD);
  correct(battle, 'trooper_1', 0, 0);
  const payload = battle.session.getSession().events.at(-1)
    ?.payload as IGmCorrectionAppliedPayload;
  expect(payload).toEqual({
    family: 'damage',
    unitId: 'target',
    location: 'trooper_1',
    armor: 0,
    structure: 0,
  });
});
