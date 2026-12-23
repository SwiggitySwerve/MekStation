/**
 * Design quirks of catalog units in a player's battle. Each quirked unit is
 * compared with the same unit read without its quirks. MegaMek applies them
 * with its quirks option on (off by default, GameOptions.java:168);
 * MekStation has no such option and always applies them.
 */
import type {
  IAttackDeclaredPayload,
  IInitiativeRolledPayload,
  IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';
import type { IPSRTriggeredPayload } from '@/types/gameplay';

import {
  attackerStateForSelected,
  forecastOptionsForAttackPlan,
  targetStateForAttackPlan,
} from '@/components/gameplay/CombatPlanningPanel.model';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { buildToHitForecast } from '@/utils/gameplay/toHit/forecast';

import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

function find(name: string, family = 'battlemechs'): string {
  const file = catalogUnitFiles(family).find((path) =>
    path.endsWith(`/${name}`),
  );
  if (!file) throw new Error(`No unit file ${name}`);
  return file;
}

const unit = (name: string): CatalogUnitFile => readCatalogUnit(find(name));

/** The same unit read without any quirk. */
const plain = (name: string): CatalogUnitFile => ({
  ...unit(name),
  quirks: [],
  weaponQuirks: {},
});

const ATLAS = plain('Atlas AS7-D');

function payloads<T>(
  battle: ICatalogBattle,
  type: GameEventType,
): readonly T[] {
  return battle.session
    .getSession()
    .events.filter((event) => event.type === type)
    .map((event) => event.payload as T);
}

function reach(battle: ICatalogBattle, phase: GamePhase): void {
  while (battle.session.getSession().currentState.phase !== phase) {
    battle.session.advancePhase();
  }
}

/** Run the attacker one hex forward, then stand in the weapon phase. */
function run(battle: ICatalogBattle): void {
  battle.session.advancePhase();
  reach(battle, GamePhase.Movement);
  const at = battle.session.getSession().currentState.units[battle.attacker.id];
  battle.session.applyMovement(
    battle.attacker.id,
    { q: at.position.q, r: at.position.r - 1 },
    at.facing,
    MovementType.Run,
  );
  reach(battle, GamePhase.WeaponAttack);
}

interface IShotOptions {
  readonly target?: CatalogUnitFile;
  readonly running?: boolean;
}

/**
 * Fire the first mount of a weapon. Returns the modifiers the player is shown
 * before firing and the ones the attack was declared with.
 */
function shot(
  attacker: CatalogUnitFile,
  weaponName: string,
  distance: number,
  { target = ATLAS, running = false }: IShotOptions = {},
) {
  const battle = catalogBattle(attacker, distance, target);
  if (running) run(battle);
  const weapon = battle.attacker.weapons.find((w) => w.name === weaponName);
  if (!weapon) throw new Error(`No ${weaponName} on ${attacker.chassis}`);
  const session = battle.session.getSession();
  const state = session.currentState.units[battle.attacker.id];
  const selected = {
    id: battle.attacker.id,
    state,
    unit: { id: battle.attacker.id, gunnery: 4 },
  } as Parameters<typeof attackerStateForSelected>[0];
  const shooter = attackerStateForSelected(selected);
  const seen = targetStateForAttackPlan(battle.target.id, session);
  if (!shooter || !seen) throw new Error('No preview');
  const [preview] = buildToHitForecast(
    shooter,
    seen,
    [
      {
        weaponId: weapon.id,
        weaponName: weapon.name,
        shortRange: weapon.shortRange,
        mediumRange: weapon.mediumRange,
        longRange: weapon.longRange,
        minRange: weapon.minRange,
      },
    ],
    running ? distance - 1 : distance,
    forecastOptionsForAttackPlan({
      isIndirectFire: false,
      grid: battle.session.getGrid(),
      selected,
      session,
      targetUnitId: battle.target.id,
    }),
  );
  battle.fire([weapon.id], [3, 4]);
  const declared = payloads<IAttackDeclaredPayload>(
    battle,
    GameEventType.AttackDeclared,
  ).at(-1);
  if (!declared) throw new Error('No attack declared');
  const named = (
    list: readonly { readonly name: string; readonly value: number }[],
  ): Record<string, number> =>
    Object.fromEntries(
      list.filter((m) => m.value !== 0).map((m) => [m.name, m.value]),
    );
  return {
    preview: { total: preview.finalToHit, ...named(preview.modifiers) },
    declared: {
      total: declared.toHitNumber,
      ...named(declared.modifiers ?? []),
    },
  };
}

describe('to-hit quirks of a catalog unit in battle', () => {
  // A landed VTOL has no altitude, so only aerospace targets fly here.
  it('takes 2 off an anti-air shot at a flying fighter', () => {
    const fighter = readCatalogUnit(find('Stingray F-90', 'aerospace'));
    const quirked = shot(unit('JagerMech JM6-A'), 'AC/2', 5, {
      target: fighter,
    });

    expect(quirked.declared).toMatchObject({ 'Anti-Air Targeting': -2 });
    expect(quirked.preview).toMatchObject({ 'Anti-Air Targeting': -2 });
  });

  it.each([
    ['Panther PNT-9R', 'PPC', 5, 'Improved Targeting', -1],
    [
      'Clint IIC Unknown',
      'ER Medium Laser (Clan)',
      8,
      'Improved Targeting',
      -1,
    ],
    [
      'Clint IIC Unknown',
      'ER Medium Laser (Clan)',
      12,
      'Improved Targeting',
      -1,
    ],
    ['Crossbow CRS-6B', 'LRM 10', 16, 'Poor Targeting', 1],
    ['Swordsman SWD-1', 'AC/5', 5, 'Accurate Weapon', -1],
  ])(
    '%s firing its %s at %i hexes shows %s',
    (name, weapon, distance, modifier, value) => {
      const quirked = shot(unit(name), weapon, distance);
      const bare = shot(plain(name), weapon, distance);

      expect(quirked.declared).toMatchObject({ [modifier]: value });
      expect(quirked.declared.total).toBe(bare.declared.total + value);
      expect(quirked.preview).toMatchObject({ [modifier]: value });
      expect(quirked.preview.total).toBe(quirked.declared.total);
    },
  );

  it('takes 1 off a stable weapon fired while running', () => {
    const quirked = shot(unit('Cestus CTS-6Y'), 'Gauss Rifle', 6, {
      running: true,
    });

    expect(quirked.declared).toMatchObject({ 'Stable Weapon': -1 });
    expect(quirked.preview).toMatchObject({ 'Stable Weapon': -1 });
  });

  // MegaMek defines Distracting (Quirks.java:90) and reads it nowhere, and
  // Low Profile only turns bare hits into glancing blows
  // (WeaponHandler.java:2445-2447).
  it.each([
    ['Gladiator A', 'Distracting'],
    ['Black Hawk A', 'Low Profile'],
  ])('is as easy to hit a %s with %s as without', (name, modifier) => {
    const quirked = shot(ATLAS, 'Medium Laser', 3, { target: unit(name) });
    const bare = shot(ATLAS, 'Medium Laser', 3, { target: plain(name) });

    expect(quirked.declared).not.toHaveProperty([modifier]);
    expect(quirked.declared.total).toBe(bare.declared.total);
    expect(quirked.preview.total).toBe(quirked.declared.total);
  });
});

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
