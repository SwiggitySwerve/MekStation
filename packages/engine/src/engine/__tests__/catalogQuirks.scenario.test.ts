/**
 * Design quirks of catalog units in a player's battle. Each quirked unit is
 * compared with the same unit read without its quirks. Quirks are on here
 * unless a battle turns them off (`catalogQuirksOff.scenario.test.ts`);
 * MegaMek's option is off by default (GameOptions.java:168).
 */
import type {
  IInitiativeRolledPayload,
  IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import { GameEventType, GamePhase } from '@/types/gameplay';

import {
  catalogBattle,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';
import {
  unit,
  plain,
  ATLAS,
  payloads,
  reach,
} from './catalogQuirks.test-helpers';
import { destroySlot, duel, strike } from './meleeBattle';

/** The opening initiative bonus of the attacker's side. */
function initiativeBonus(attacker: CatalogUnitFile): number {
  const battle = catalogBattle(attacker, 3, ATLAS);
  const [rolled] = payloads<IInitiativeRolledPayload>(
    battle,
    GameEventType.InitiativeRolled,
  );
  return rolled.playerModifier ?? 0;
}

describe('initiative quirks of a catalog unit in battle', () => {
  it.each([
    ['Emperor EMP-5A', 1],
    ['Cyclops CP-10-Z', 2],
  ])('a %s adds %i to its side', (name, bonus) => {
    expect(initiativeBonus(unit(name))).toBe(bonus);
    expect(initiativeBonus(plain(name))).toBe(0);
  });
});

/** Target number of the piloting check a unit makes after 20 damage. */
function damagePsr(target: CatalogUnitFile): number {
  const battle = catalogBattle(unit('Atlas AS7-D'), 3, target);
  const gun = battle.attacker.weapons.find((w) => w.name === 'AC/20');
  if (!gun) throw new Error('No AC/20');
  // A hit on the centre torso.
  battle.fire([gun.id], [4, 3, 4, 3]);
  reach(battle, GamePhase.End);
  battle.session.advancePhase();
  const resolved = payloads<{
    unitId: string;
    targetNumber: number;
    reasonCode?: string;
  }>(battle, GameEventType.PSRResolved).find(
    (psr) => psr.unitId === battle.target.id && psr.reasonCode === '20+_damage',
  );
  if (!resolved) throw new Error('No piloting check');
  return resolved.targetNumber;
}

describe('piloting quirks of a catalog unit in battle', () => {
  it.each([
    ['Toro TR-A-6', 1],
    ['Huron Warrior HUR-WO-RX4', 1],
    ['Chameleon TRC-4B', -1],
  ])('the damage check of a %s moves by %i', (name, modifier) => {
    expect(damagePsr(unit(name))).toBe(damagePsr(plain(name)) + modifier);
  });
});

/** Declare the attacker's physical attack, after the other side if it moves first. */
function declare(
  battle: ICatalogBattle,
  type: 'punch' | 'kick' | 'trip',
  limb: 'leftArm' | 'rightArm' | 'leftLeg',
): IPhysicalAttackDeclaredPayload | undefined {
  reach(battle, GamePhase.PhysicalAttack);
  const apply = (): IPhysicalAttackDeclaredPayload | undefined => {
    battle.session.applyPhysicalAttack(
      battle.attacker.id,
      battle.target.id,
      type,
      limb,
    );
    return payloads<IPhysicalAttackDeclaredPayload>(
      battle,
      GameEventType.PhysicalAttackDeclared,
    ).at(-1);
  };
  const first = apply();
  if (first) return first;
  battle.session.completePhysicalAttack(battle.target.id);
  return apply();
}

/** Target number of the piloting check a kicked or tripped unit makes. */
function knockedPsr(target: CatalogUnitFile, type: 'kick' | 'trip'): number {
  // Trip is a TacOps option.
  const rules = type === 'trip' ? ['tacops_trip_attack'] : [];
  const battle = catalogBattle(unit('Atlas AS7-D'), 1, target, rules);
  if (!declare(battle, type, 'leftLeg')) throw new Error('Not declared');
  battle.load([6, 5, 3]);
  reach(battle, GamePhase.End);
  battle.session.advancePhase();
  const resolved = payloads<{ unitId: string; targetNumber: number }>(
    battle,
    GameEventType.PSRResolved,
  ).find((psr) => psr.unitId === battle.target.id);
  if (!resolved) throw new Error('No piloting check');
  return resolved.targetNumber;
}

describe('a stable catalog unit in battle', () => {
  it.each(['kick', 'trip'] as const)(
    'rolls 1 easier to stay up after a %s',
    (type) => {
      const bare = knockedPsr(plain('Helepolis HEP-1H'), type);

      expect(knockedPsr(unit('Helepolis HEP-1H'), type)).toBe(bare - 1);
    },
  );
});

/** The attacker's punch or kick, declared against an Atlas in the next hex. */
function physical(
  attacker: CatalogUnitFile,
  type: 'punch' | 'kick',
  limb: 'leftArm' | 'rightArm' | 'leftLeg',
) {
  return declare(catalogBattle(attacker, 1), type, limb)?.toHitNumber;
}

describe('arm quirks of a catalog unit in battle', () => {
  it.each(['leftArm', 'rightArm'] as const)(
    'punches 1 easier with a battle fist on the %s',
    (limb) => {
      const bare = physical(plain('Hunchback HBK-4G'), 'punch', limb);

      expect(bare).toBeDefined();
      expect(physical(unit('Hunchback HBK-4G'), 'punch', limb)).toBe(
        (bare ?? 0) - 1,
      );
    },
  );

  // PunchAttackAction.java:325-338: the bonus asks only that the punching arm
  // was built with a hand; a destroyed one still adds its own +1.
  it.each<[string, string | undefined, number]>([
    ['neither hand lost', undefined, 0],
    ['the right hand lost', 'right_arm', 0],
    ['the left hand lost', 'left_arm', 1],
  ])('punches left with battle fists, %s', (_name, lost, penalty) => {
    const battle = duel('battlemechs/1-age-of-war/standard/Archer ARC-2R');
    if (lost) destroySlot(battle, 'Hand Actuator', lost);

    // Piloting 5, less 1 for the battle fist.
    expect(strike(battle, 'punch', [], 'leftArm').declared.toHitNumber).toBe(
      4 + penalty,
    );
  });

  it('cannot punch without arms', () => {
    expect(
      physical(plain('Catapult CPLT-C1'), 'punch', 'leftArm'),
    ).toBeDefined();
    expect(
      physical(unit('Catapult CPLT-C1'), 'punch', 'leftArm'),
    ).toBeUndefined();
  });
});

describe('weapon cooling quirks of a catalog unit in battle', () => {
  it.each([
    ['Emperor EMP-5A', 'Large Laser', 7],
    ['Crossbow CRS-X', 'Large Laser', 9],
    ['Mongrel MGL-T1', 'AC/5', 3],
  ])('a %s makes heat for its quirked %s: %i', (name, weaponName, heat) => {
    const battle = catalogBattle(unit(name), 3, ATLAS);
    const weapon = battle.attacker.weapons.find((w) => w.name === weaponName);
    if (!weapon) throw new Error(`No ${weaponName}`);
    battle.fire([weapon.id], [3, 4]);
    reach(battle, GamePhase.End);
    const fired = payloads<{
      unitId: string;
      amount: number;
      source: string;
    }>(battle, GameEventType.HeatGenerated).filter(
      (entry) =>
        entry.unitId === battle.attacker.id && entry.source === 'firing',
    );

    expect(fired.map((entry) => entry.amount)).toEqual([heat]);
  });
});
