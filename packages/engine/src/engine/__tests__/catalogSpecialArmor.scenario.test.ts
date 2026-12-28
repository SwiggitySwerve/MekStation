/**
 * Reflective and Ferro-Lamellor armor on aircraft, what reflective armor
 * lets through of plasma heat, and the armor of battle armor squads (MegaMek
 * 48fcb2f64a1b TWDamageManager.java:3228-3249,3485-3575,
 * PlasmaRifleHandler.java:81-112,173-181, PlasmaCannonHandler.java:296-297,
 * FlamerHandler.java:119-123).
 */
import {
  GameEventType,
  type IDamageAppliedPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { criticalRollModifier } from '@/utils/gameplay/criticalHitResolution/criticalRollModifier';
import {
  averageHitDamage,
  hitEffect,
} from '@/utils/gameplay/damage/targetHeat';

import { catalogBattle, reloaded, type CatalogUnitFile } from './catalogBattle';

const AWESOME = 'battlemechs/2-star-league/standard/Awesome AWS-8Q';

/** Damage events of one weapon that hits with 6+6, on a location roll of 3+4. */
function hit(attacker: string, weapon: string, target: string) {
  // Ten hexes is where the two deploy, so neither has to walk.
  const battle = catalogBattle(attacker, 10, target);
  const gun = battle.attacker.weapons.find(({ name }) => name === weapon)!;
  const { events } = battle.fire([gun.id], [6, 6, 3, 4]);
  return {
    target: battle.target,
    damage: events
      .filter(({ type }) => type === GameEventType.DamageApplied)
      .map(({ payload }) => payload as IDamageAppliedPayload),
  };
}

describe('special armor on aircraft', () => {
  it.each([
    ['Reflective halves a PPC', 'aerospace/Kublai E', 'PPC', 5],
    [
      'Ferro-Lamellor takes a fifth off a PPC',
      'aerospace/Slayer SL-CX1',
      'PPC',
      8,
    ],
  ])('%s', (_, target, weapon, lost) => {
    const shot = hit(AWESOME, weapon, target);
    const [first] = shot.damage;
    const before =
      shot.target.armor[
        first.location.charAt(0).toLowerCase() +
          first.location.slice(1).replace(/ /g, '')
      ];
    expect(before - first.armorRemaining).toBe(lost);
  });
});

/** TWGameManager.java:23254-23264. */
describe('Anti-Penetrative Ablation armor of a catalog BattleMech', () => {
  const NYX = 'battlemechs/6-dark-age/experimental/Nyx NX-110';

  it.each([
    [4, 5, 0],
    [5, 5, 1],
  ])(
    'a through-armor critical roll of %i and %i gives %i',
    (first, second, criticals) => {
      const battle = catalogBattle(AWESOME, 10, NYX);
      const gun = battle.attacker.weapons.find(({ name }) => name === 'PPC')!;
      // It hits, and two ones strike the center torso through the armor. A
      // critical roll takes the first of two dice each time.
      const { events } = battle.fire(
        [gun.id],
        [6, 6, 1, 1, first, 1, second, 1],
      );
      expect(
        events.filter(({ type }) => type === GameEventType.CriticalHitResolved),
      ).toHaveLength(criticals);
    },
  );

  it('counts the armor of the side that was struck', () => {
    const { target } = catalogBattle(AWESOME, 10, NYX);
    const bareBack = {
      ...target,
      armor: { ...target.armor, center_torso_rear: 0 },
    };
    expect(criticalRollModifier(target, 'center_torso_rear')).toBe(-2);
    expect(criticalRollModifier(bareBack, 'center_torso_rear')).toBe(0);
    expect(criticalRollModifier(bareBack, 'center_torso')).toBe(-2);
  });
});

describe('plasma heat against reflective armor', () => {
  const target = {
    unitType: UnitType.BATTLEMECH,
    armor: { center_torso: 8 },
    armorTypeByLocation: { center_torso: 'Reflective' },
  } as unknown as IUnitGameState;

  it('is halved while armor is left after the halved damage', () => {
    expect(
      hitEffect(
        { weaponId: 'plasma-rifle', weaponName: 'Plasma Rifle', damage: 10 },
        target,
        'center_torso',
        () => 5,
      ),
    ).toEqual({ damage: 10, targetHeat: 2 });
  });
});

describe('the armor of a catalog battle armor squad', () => {
  const STANDARD = 'battlearmor/Djinn Battle Armor (Sqd4)';
  const REFLECTIVE =
    "battlearmor/Djinn Battle Armor (Reflective) 'Terrorizer' [Flamer] (Sqd4)";
  const REACTIVE = 'battlearmor/Quirinus Battle Armor [MG](Sqd4)';
  const FIRE_RESISTANT = 'battlearmor/Golem Assault Armor (Sqd4)';
  const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
  const TANDEM = reloaded(ATLAS, /^IS Ammo SRM-6$/, 'SRM Tandem-Charge Ammo');
  const FIRESTARTER = 'battlemechs/1-age-of-war/standard/Firestarter FS9-A';
  const PLASMA_RIFLE =
    'battlemechs/4-clan-invasion/advanced/Cataphract CTF-5MOC (Naomi)';
  const PLASMA_CANNON = 'battlemechs/5-civil-war/advanced/Karhu Prime';

  /**
   * Damage, armor left and structure left of every trooper hit by one weapon
   * that hits with 6+6. The dice after it are `dice`, then threes, so a hit
   * strikes the third trooper.
   */
  function struck(
    attacker: string | CatalogUnitFile,
    weapon: RegExp,
    target: string,
    distance: number,
    dice: readonly number[] = [],
  ) {
    const battle = catalogBattle(attacker, distance, target);
    const gun = battle.attacker.weapons.find(({ name }) => weapon.test(name))!;
    const { events } = battle.fire([gun.id], [6, 6, ...dice]);
    return events
      .filter(({ type }) => type === GameEventType.DamageApplied)
      .map(({ payload }) => payload as IDamageAppliedPayload)
      .filter(({ unitId }) => unitId === 'target')
      .map((hit) => [hit.damage, hit.armorRemaining, hit.structureRemaining]);
  }
  /** A cluster roll of 2: two missiles of an SRM 6. */
  const TWO_MISSILES = [1, 1];

  it('halves an energy hit on reflective armor', () => {
    expect(struck(AWESOME, /^PPC$/, STANDARD, 10)).toEqual([[6, 0, 0]]);
    expect(struck(AWESOME, /^PPC$/, REFLECTIVE, 10)).toEqual([[5, 1, 1]]);
    // Reactive armor does nothing against it.
    expect(struck(AWESOME, /^PPC$/, REACTIVE, 10)).toEqual([[9, 0, 0]]);
  });

  it('halves each missile on reactive armor', () => {
    expect(struck(ATLAS, /SRM 6/, REACTIVE, 3, TWO_MISSILES)).toEqual([
      [1, 7, 1],
      [1, 6, 1],
    ]);
    // Reflective armor does nothing against them.
    expect(struck(ATLAS, /SRM 6/, REFLECTIVE, 3, TWO_MISSILES)).toEqual([
      [2, 4, 1],
      [2, 2, 1],
    ]);
  });

  // MegaMek's kill roll of 10 or more makes a new hit without the missile type
  // (SRMTandemChargeHandler.java:149-152), so only the others are halved.
  it('halves a tandem charge on reactive armor unless it kills', () => {
    const killRoll12 = [1, 1, 6, 1, 6, 1];
    expect(
      struck(TANDEM, /SRM 6/, REACTIVE, 3, [...TWO_MISSILES, ...killRoll12]),
    ).toEqual([
      [9, 0, 0],
      [1, 7, 1],
    ]);
  });

  it('keeps a flamer off fire-resistant armor', () => {
    expect(struck(FIRESTARTER, /^Flamer$/, STANDARD, 2)).toEqual([[2, 3, 1]]);
    expect(struck(FIRESTARTER, /^Flamer$/, FIRE_RESISTANT, 2)).toEqual([]);
    expect(struck(REFLECTIVE, /Flamer/, FIRE_RESISTANT, 1)).toEqual([]);
    // What previews and the computer count.
    const { attacker, target, session } = catalogBattle(
      FIRESTARTER,
      2,
      FIRE_RESISTANT,
    );
    const flamer = attacker.weapons.find(({ name }) => name === 'Flamer')!;
    const squad = session.getSession().currentState.units[target.id];
    expect(averageHitDamage(flamer, squad)).toBe(0);
  });

  it('takes half a plasma rifle and nothing of a plasma cannon on fire-resistant armor', () => {
    expect(struck(PLASMA_RIFLE, /Plasma Rifle/, FIRE_RESISTANT, 6)).toEqual([
      [5, 13, 1],
    ]);
    expect(struck(PLASMA_CANNON, /Plasma Cannon/, FIRE_RESISTANT, 6)).toEqual(
      [],
    );
  });

  // MegaMek gives the hit of an infantry weapon no damage type.
  it.each([
    ['fire-resistant', FIRE_RESISTANT],
    ['reflective', REFLECTIVE],
  ])("takes a platoon's flamers in full on %s armor", (_, squad) => {
    const hits = struck('infantry/clan-foot-point-flamer', /./, squad, 0);
    expect(hits.slice(0, 3).map(([damage]) => damage)).toEqual([2, 2, 2]);
  });
});
