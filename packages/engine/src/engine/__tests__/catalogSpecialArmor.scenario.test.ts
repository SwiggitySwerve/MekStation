/**
 * Reflective and Ferro-Lamellor armor on aircraft, and what reflective armor
 * lets through of plasma heat (MegaMek 48fcb2f64a1b
 * TWDamageManager.java:3228-3249,3485-3559, PlasmaRifleHandler.java:81-112).
 */
import {
  GameEventType,
  type IDamageAppliedPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { criticalRollModifier } from '@/utils/gameplay/criticalHitResolution/criticalRollModifier';
import { hitEffect } from '@/utils/gameplay/damage/targetHeat';

import { catalogBattle } from './catalogBattle';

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
