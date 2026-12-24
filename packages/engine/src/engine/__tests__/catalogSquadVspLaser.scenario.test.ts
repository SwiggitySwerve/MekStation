/**
 * Battle armor's own variable speed pulse lasers lose damage and accuracy with
 * distance like the 'Mech ones (ISBALaserVSPSmall.java:65-76,
 * ISBALaserVSPMedium.java:64-75, VariableSpeedPulseLaserWeapon.java:58-105,
 * MegaMek 48fcb2f64a1b).
 */
import {
  GameEventType,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
} from '@/types/gameplay';
import { expectedDamage } from '@/utils/gameplay/damage/expectedDamage';
import { averageSmallUnitDamage } from '@/utils/gameplay/smallUnitFire';

import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';

const files = catalogUnitFiles('battlearmor');
const TENGU = 'Tengu Heavy Battle Armor (SVSP)(Sqd4)';
const PHALANX = 'Phalanx Battle Armor (D)(Sqd4)';

it.each([
  [TENGU, 'Small VSP Laser', 2, 5, -3],
  [TENGU, 'Small VSP Laser', 4, 4, -2],
  [TENGU, 'Small VSP Laser', 5, 3, -1],
  [PHALANX, 'Medium VSP Laser', 2, 9, -3],
  [PHALANX, 'Medium VSP Laser', 5, 7, -2],
  [PHALANX, 'Medium VSP Laser', 6, 5, -1],
])(
  '%s: one hit of its %s at %i hexes does %i, at %i to hit',
  (name, mount, distance, damage, accuracy) => {
    const file = files.find((path) => path.endsWith(`/${name}`));
    if (!file) throw new Error(`No unit file ${name}`);
    const battle = catalogBattle(readCatalogUnit(file), distance);
    battle.nextWeaponPhase();
    const weapon = battle.attacker.weapons.find((w) => w.name === mount);
    if (!weapon)
      throw new Error(battle.attacker.weapons.map((w) => w.name).join(', '));

    expect(expectedDamage(weapon, 1, { range: distance })).toBe(damage);

    const { events } = battle.fire([weapon.id], [6, 6, 6, 6, 3, 4]);
    const declared = events.find((e) => e.type === GameEventType.AttackDeclared)
      ?.payload as IAttackDeclaredPayload;
    expect(
      declared.modifiers.find(({ name }) => name === 'Weapon Accuracy')?.value,
    ).toBe(accuracy);
    const shot = events.find((e) => e.type === GameEventType.AttackResolved)
      ?.payload as IAttackResolvedPayload;
    // Double sixes on the cluster table: all four troopers hit.
    expect(shot.hitGroups?.map((hit) => hit.damage)).toEqual(
      Array.from({ length: 4 }, () => damage),
    );

    const { units } = battle.session.getSession().currentState;
    expect(
      averageSmallUnitDamage({
        attacker: units[battle.attacker.id],
        target: units[battle.target.id],
        facts: units[battle.attacker.id].smallUnitWeaponsById?.[weapon.id],
        weapon,
        shotsFired: 1,
        clusterRound: false,
        distance,
      })! % damage,
    ).toBe(0);
  },
);
