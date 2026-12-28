import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

/**
 * Previews and the computer player against Hardened and Ferro-Lamellor armor
 * follow the battle's own `absorbWithArmor` rule (MegaMek 48fcb2f64a1b
 * TWDamageManager.java:3482-3501, 3614-3651, 3691-3710).
 */
import { damageAgainst } from '@/simulation/ai/AIWeaponDamage';
import {
  GameEventType,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IUnitGameState,
  type IWeaponStatus,
} from '@/types/gameplay';
import { weaponImpactForStatus } from '@/utils/gameplay/combatProjection.weaponOptions';
import { expectedClusterHitsForSize } from '@/utils/gameplay/damage/expectedDamage';

import { toAIUnitState } from '../GameEngine.helpers';
import {
  catalogBattle,
  changeUnit,
  readCatalogUnit,
  reloaded,
  type CatalogUnitFile,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const AWESOME = 'battlemechs/2-star-league/standard/Awesome AWS-8Q';
const EMPEROR = 'battlemechs/1-age-of-war/standard/Emperor EMP-1A';
const ANNIHILATOR = 'battlemechs/3-succession-wars/advanced/Annihilator ANH-2A';
const DAEDALUS = 'battlemechs/4-clan-invasion/standard/Daedalus DAD-4A';
const HARDENED_MEK =
  "battlemechs/3-succession-wars/standard/Titan TI-1Ak 'Highshooter'";
const HARDENED_TANK = 'vehicles/Narukami Heavy Tank NK-1C';
const LAMELLOR_MEK = 'battlemechs/5-civil-war/standard/Osteon A';
const LAMELLOR_TANK = 'vehicles/Eurus MBT A';
const LAMELLOR_FIGHTER = 'aerospace/Slayer SL-CX1';

const PIERCING = reloaded(
  EMPEROR,
  /^IS Ammo AC\/5$/,
  'AC/5 Armor-Piercing Ammo',
);
const TANDEM = reloaded(ATLAS, /^IS Ammo SRM-6$/, 'SRM Tandem-Charge Ammo');
const ACID = reloaded(ATLAS, /^IS Ammo SRM-6$/, 'SRM 6 Acid Ammo');

function armored(type: string, file: string = ATLAS): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    armor: { ...(unit.armor as object), type },
  } as unknown as CatalogUnitFile;
}

const hullLoss = (before: IUnitGameState, after: IUnitGameState): number => {
  const combatBefore = before.combatState;
  const combatAfter = after.combatState;
  const armorBefore: Readonly<Record<string, number>> =
    combatBefore?.kind === 'vehicle'
      ? (combatBefore.state.armor as unknown as Record<string, number>)
      : combatBefore?.kind === 'aero'
        ? (combatBefore.state.armorByArc as unknown as Record<string, number>)
        : before.armor;
  const armorAfter: Readonly<Record<string, number>> =
    combatAfter?.kind === 'vehicle'
      ? (combatAfter.state.armor as unknown as Record<string, number>)
      : combatAfter?.kind === 'aero'
        ? (combatAfter.state.armorByArc as unknown as Record<string, number>)
        : after.armor;
  const structureBefore: Readonly<Record<string, number>> =
    combatBefore?.kind === 'vehicle'
      ? (combatBefore.state.structure as unknown as Record<string, number>)
      : combatBefore?.kind === 'aero'
        ? { si: combatBefore.state.currentSI }
        : before.structure;
  const structureAfter: Readonly<Record<string, number>> =
    combatAfter?.kind === 'vehicle'
      ? (combatAfter.state.structure as unknown as Record<string, number>)
      : combatAfter?.kind === 'aero'
        ? { si: combatAfter.state.currentSI }
        : after.structure;
  let lost = 0;
  for (const [loc, pts] of Object.entries(armorBefore)) {
    lost += pts - (armorAfter[loc] ?? 0);
  }
  for (const [loc, pts] of Object.entries(structureBefore)) {
    lost += pts - (structureAfter[loc] ?? 0);
  }
  return lost;
};

/** Set every armored location of the target to `points`. */
function setAllArmor(
  battle: ReturnType<typeof catalogBattle>,
  points: number,
): void {
  changeUnit(battle.session, 'target', (unit) => {
    const armor = Object.fromEntries(
      Object.keys(unit.armor).map((loc) => [loc, points]),
    );
    if (unit.combatState?.kind === 'vehicle') {
      const vehicleState = unit.combatState.state;
      const vehicleArmor = Object.fromEntries(
        Object.keys(vehicleState.armor).map((loc) => [loc, points]),
      );
      return {
        armor,
        combatState: {
          kind: 'vehicle',
          state: {
            ...vehicleState,
            armor: vehicleArmor as typeof vehicleState.armor,
          },
        },
      };
    }
    return { armor };
  });
}

function previewAndAI(
  battle: ReturnType<typeof catalogBattle>,
  weapon: RegExp,
  distance = 3,
  mode?: WeaponFireMode,
) {
  const gun = battle.attacker.weapons.find(({ name }) => weapon.test(name))!;
  const { units } = battle.session.getSession().currentState;
  const status = {
    ...gun,
    ...(mode ? { mode } : {}),
    ranges: { short: 6, medium: 12, long: 20, extreme: 25 },
  } as unknown as IWeaponStatus;
  const shooter = toAIUnitState(units.attacker, battle.attacker.weapons, 4);
  return [
    weaponImpactForStatus(status, distance, units.target, units.attacker)
      .damage,
    damageAgainst(
      gun,
      toAIUnitState(units.target, battle.target.weapons, 4),
      shooter,
    ),
  ] as const;
}

/** Hull (armor + structure) lost by `target` to one hitting shot. */
function battleLoss(
  attacker: string | CatalogUnitFile,
  weapon: RegExp,
  target: string | CatalogUnitFile,
  options: {
    readonly distance?: number;
    readonly dice?: readonly number[];
    readonly mode?: WeaponFireMode;
    readonly armorPoints?: number;
  } = {},
): number {
  const distance = options.distance ?? 3;
  const battle = catalogBattle(attacker, distance, target);
  if (options.armorPoints !== undefined) {
    setAllArmor(battle, options.armorPoints);
  }
  const gun = battle.attacker.weapons.find(({ name }) => weapon.test(name))!;
  const before = battle.session.getSession().currentState.units.target;
  battle.fire(
    [gun.id],
    [6, 6, ...(options.dice ?? [3, 4])],
    options.mode ? { [gun.id]: options.mode } : undefined,
  );
  const after = battle.session.getSession().currentState.units.target;
  return hullLoss(before, after);
}

const damageEvents = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => payload as IDamageAppliedPayload)
    .filter(({ unitId }) => unitId === 'target');

describe('previews and computer player against Hardened armor', () => {
  it.each([
    ['PPC', AWESOME, /^PPC$/, 5],
    ['Medium Laser', ATLAS, /^Medium Laser$/, 2.5],
    ['AC/5 standard', EMPEROR, /^AC\/5$/, 2.5],
    ['AC/5 armor-piercing', PIERCING, /^AC\/5$/, 5],
  ])(
    'matches the battle on a Hardened BattleMech for %s',
    (_, attacker, weapon, expected) => {
      const battle = catalogBattle(attacker, 3, HARDENED_MEK);
      expect(previewAndAI(battle, weapon)).toEqual([expected, expected]);
      expect(battleLoss(attacker, weapon, HARDENED_MEK)).toBe(expected);
    },
  );

  it('matches the battle on a Hardened BattleMech for Streak SRM 6 and LRM 20', () => {
    // Streak SRM 6 lands all 6 missiles (6 * 2 dmg -> 6 * 1 on Hardened).
    const streakBattle = catalogBattle(DAEDALUS, 3, HARDENED_MEK);
    expect(previewAndAI(streakBattle, /Streak SRM 6/)).toEqual([6, 6]);
    expect(battleLoss(DAEDALUS, /Streak SRM 6/, HARDENED_MEK)).toBe(6);

    // LRM 20 full salvo: four 5-point clusters (4 * 2.5 = 10 on Hardened).
    const lrmBattle = catalogBattle(ATLAS, 3, HARDENED_MEK);
    expect(previewAndAI(lrmBattle, /LRM 20/)).toEqual([10, 10]);
    // Cluster roll 6+6 lands all 20 missiles -> 10 points lost.
    expect(battleLoss(ATLAS, /LRM 20/, HARDENED_MEK, { dice: [6, 6] })).toBe(
      10,
    );
  });

  it('matches the 2d6 cluster average for LB 10-X Cluster on Hardened armor', () => {
    // Every 1-point pellet removes 0.5 hardened armor.
    let weighted = 0;
    for (let d1 = 1; d1 <= 6; d1++) {
      for (let d2 = 1; d2 <= 6; d2++) {
        weighted +=
          battleLoss(ANNIHILATOR, /LB 10-X/, HARDENED_MEK, {
            mode: 'Cluster',
            dice: [d1, d2, 3, 4],
          }) / 36;
      }
    }
    const battle = catalogBattle(ANNIHILATOR, 3, HARDENED_MEK);
    const [preview] = previewAndAI(battle, /LB 10-X/, 3, 'Cluster');
    expect(preview).toBeCloseTo(expectedClusterHitsForSize(10, 0) * 0.5, 6);
    expect(preview).toBeCloseTo(weighted, 6);
  });

  it('counts full damage for tandem-charge missiles and halved for acid on Hardened armor', () => {
    const tandemBattle = catalogBattle(TANDEM, 3, HARDENED_MEK);
    expect(previewAndAI(tandemBattle, /SRM 6/)).toEqual([12, 12]);
    // Roll 6+6 on cluster table -> all 6 missiles land for 12 points.
    expect(battleLoss(TANDEM, /SRM 6/, HARDENED_MEK, { dice: [6, 6] })).toBe(
      12,
    );

    // Acid SRMs do not eat Hardened armor, so Hardened halves each 2-point hit.
    const acidBattle = catalogBattle(ACID, 3, HARDENED_MEK);
    const [acidPreview, acidAI] = previewAndAI(acidBattle, /SRM 6/);
    expect(acidPreview).toBe(6);
    const stdBattle = catalogBattle(ACID, 3, ATLAS);
    const [, stdAI] = previewAndAI(stdBattle, /SRM 6/);
    expect(acidAI).toBeCloseTo(stdAI / 2, 6);
  });

  it('counts armor overflow when Hardened armor is nearly gone or stripped', () => {
    // 2 hardened armor stops 4 damage: a 10-point PPC loses 2 armor + 6 IS = 8.
    const low = catalogBattle(AWESOME, 3, HARDENED_MEK);
    setAllArmor(low, 2);
    expect(previewAndAI(low, /^PPC$/)).toEqual([8, 8]);
    expect(battleLoss(AWESOME, /^PPC$/, HARDENED_MEK, { armorPoints: 2 })).toBe(
      8,
    );

    // 0.5 hardened armor stops 1 damage: a 5-point laser loses 0.5 + 4 = 4.5.
    const half = catalogBattle(ATLAS, 3, HARDENED_MEK);
    setAllArmor(half, 0.5);
    expect(previewAndAI(half, /^Medium Laser$/)).toEqual([4.5, 4.5]);
    expect(
      battleLoss(ATLAS, /^Medium Laser$/, HARDENED_MEK, { armorPoints: 0.5 }),
    ).toBe(4.5);

    // 0 armor: full damage.
    const stripped = catalogBattle(AWESOME, 3, HARDENED_MEK);
    setAllArmor(stripped, 0);
    expect(previewAndAI(stripped, /^PPC$/)).toEqual([10, 10]);
  });

  it('counts Hardened armor on a vehicle', () => {
    const battle = catalogBattle(AWESOME, 3, HARDENED_TANK);
    expect(previewAndAI(battle, /^PPC$/)).toEqual([5, 5]);
    expect(battleLoss(AWESOME, /^PPC$/, HARDENED_TANK)).toBe(5);
  });

  it('averages AC/20 across locations when head armor (9) overflows by 2', () => {
    // Titan TI-1Ak has 11 locations: 10 with >= 10 armor (take 10), head with 9 (takes 9+2 = 11).
    const battle = catalogBattle(ATLAS, 3, HARDENED_MEK);
    const expected = (10 * 10 + 11) / 11;
    const [preview, ai] = previewAndAI(battle, /AC\/20/);
    expect(preview).toBeCloseTo(expected, 6);
    expect(ai).toBeCloseTo(expected, 6);
  });
});

describe('previews and computer player against Ferro-Lamellor armor', () => {
  it.each([
    ['AC/20', ATLAS, /AC\/20/, 16],
    ['PPC', AWESOME, /^PPC$/, 8],
    ['Medium Laser', ATLAS, /^Medium Laser$/, 4],
    ['AC/5 standard', EMPEROR, /^AC\/5$/, 4],
    ['AC/5 armor-piercing', PIERCING, /^AC\/5$/, 5],
  ])(
    'matches the battle on a Ferro-Lamellor BattleMech for %s',
    (_, attacker, weapon, expected) => {
      const battle = catalogBattle(attacker, 3, LAMELLOR_MEK);
      expect(previewAndAI(battle, weapon)).toEqual([expected, expected]);
      expect(battleLoss(attacker, weapon, LAMELLOR_MEK)).toBe(expected);
    },
  );

  it('reduces cluster weapons per cluster on Ferro-Lamellor armor', () => {
    // Streak SRM 6: six 2-point missiles, each floor(2*4/5) = 1 -> 6 (not floor(12*4/5) = 9).
    const streakBattle = catalogBattle(DAEDALUS, 3, LAMELLOR_MEK);
    expect(previewAndAI(streakBattle, /Streak SRM 6/)).toEqual([6, 6]);
    expect(battleLoss(DAEDALUS, /Streak SRM 6/, LAMELLOR_MEK)).toBe(6);

    // LRM 20: four 5-point clusters, each floor(5*4/5) = 4 -> 16.
    const lrmBattle = catalogBattle(ATLAS, 3, LAMELLOR_MEK);
    expect(previewAndAI(lrmBattle, /LRM 20/)).toEqual([16, 16]);
    expect(battleLoss(ATLAS, /LRM 20/, LAMELLOR_MEK, { dice: [6, 6] })).toBe(
      16,
    );

    // LB 10-X Cluster: 1-point pellets, each floor(1*4/5) = 0 -> 0.
    const lbxBattle = catalogBattle(ANNIHILATOR, 3, LAMELLOR_MEK);
    const [preview] = previewAndAI(lbxBattle, /LB 10-X/, 3, 'Cluster');
    expect(preview).toBe(0);
    expect(
      battleLoss(ANNIHILATOR, /LB 10-X/, LAMELLOR_MEK, {
        mode: 'Cluster',
        dice: [6, 6, 3, 4],
      }),
    ).toBe(0);
  });

  it('does not reduce tandem-charge or anti-armor missiles on Ferro-Lamellor', () => {
    const tandemBattle = catalogBattle(TANDEM, 3, LAMELLOR_MEK);
    expect(previewAndAI(tandemBattle, /SRM 6/)).toEqual([12, 12]);
    expect(battleLoss(TANDEM, /SRM 6/, LAMELLOR_MEK, { dice: [6, 6] })).toBe(
      12,
    );

    const acidLamellor = catalogBattle(ACID, 3, LAMELLOR_MEK);
    const acidStd = catalogBattle(ACID, 3, ATLAS);
    const [, lamellorAI] = previewAndAI(acidLamellor, /SRM 6/);
    const [, stdAI] = previewAndAI(acidStd, /SRM 6/);
    expect(lamellorAI).toBeCloseTo(stdAI * 1.5, 6);
  });

  it('reduces hits as long as any Ferro-Lamellor armor remains, and stops at 0', () => {
    // 1 armor left: AC/20 is reduced to 16 first, then 1 armor + 15 IS = 16.
    const oneLeft = catalogBattle(ATLAS, 3, armored('FERRO_LAMELLOR'));
    setAllArmor(oneLeft, 1);
    expect(previewAndAI(oneLeft, /AC\/20/)).toEqual([16, 16]);
    expect(
      battleLoss(ATLAS, /AC\/20/, armored('FERRO_LAMELLOR'), {
        armorPoints: 1,
      }),
    ).toBe(16);

    const stripped = catalogBattle(ATLAS, 3, armored('FERRO_LAMELLOR'));
    setAllArmor(stripped, 0);
    expect(previewAndAI(stripped, /AC\/20/)).toEqual([20, 20]);
  });

  it('counts Ferro-Lamellor armor on a vehicle and an aerospace fighter', () => {
    const tankBattle = catalogBattle(AWESOME, 3, LAMELLOR_TANK);
    expect(previewAndAI(tankBattle, /^PPC$/)).toEqual([8, 8]);
    expect(battleLoss(AWESOME, /^PPC$/, LAMELLOR_TANK)).toBe(8);

    const fighterStd = catalogBattle(EMPEROR, 10, LAMELLOR_FIGHTER);
    expect(previewAndAI(fighterStd, /^AC\/5$/, 10)).toEqual([4, 4]);
    expect(
      battleLoss(EMPEROR, /^AC\/5$/, LAMELLOR_FIGHTER, { distance: 10 }),
    ).toBe(4);

    const fighterAP = catalogBattle(PIERCING, 10, LAMELLOR_FIGHTER);
    expect(previewAndAI(fighterAP, /^AC\/5$/, 10)).toEqual([5, 5]);
    const gun = fighterAP.attacker.weapons.find(({ name }) =>
      /^AC\/5$/.test(name),
    )!;
    const { events } = fighterAP.fire([gun.id], [6, 6, 3, 4]);
    const [first] = damageEvents(events);
    const arc =
      first.location.charAt(0).toLowerCase() +
      first.location.slice(1).replace(/ /g, '');
    expect(fighterAP.target.armor[arc] - first.armorRemaining).toBe(5);
  });
});
