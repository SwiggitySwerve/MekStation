/**
 * The damage type of each battle armor squad weapon, by its MegaMek
 * 48fcb2f64a1b handler. A plain WeaponHandler leaves the type at DAMAGE_NONE
 * (WeaponHandler.java:140), which halving and reflective armor do not count
 * (TWDamageManager.java:3502-3575).
 */
import { damageAgainst } from '@/simulation/ai/AIWeaponDamage';
import { GameSide, type IWeaponStatus } from '@/types/gameplay';
import { weaponImpactForStatus } from '@/utils/gameplay/combatProjection.weaponOptions';
import { weaponHitKind } from '@/utils/gameplay/damage/specialArmor';

import { toAIUnitState } from '../GameEngine.helpers';
import {
  adapted,
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const MACHINE_GUN = [
  'battlearmor/Wraith Battle Armor (Sqd6)',
  /Machine Gun/,
] as const;
const MORTAR = [
  'battlearmor/Phalanx Battle Armor (C)(Sqd6)',
  /Mortar/,
] as const;
const PLASMA = [
  'battlearmor/Xiphos Assault Battle Armor B(Sqd6)',
  /Plasma Rifle/,
] as const;
const SRM = ['battlearmor/Warg Assault Battle Armor (Sqd6)', /^SRM/] as const;

// AdvancedSRMHandler, SRMHandler, LRMHandler, MRMHandler, RLHandler and
// NarcHandler extend MissileWeaponHandler (:90).
const MISSILE = [
  ...[2, 3, 5, 6].map((size) => `Advanced SRM ${size}`),
  ...['2 (OS)', '4 (OS)'].map((size) => `Advanced SRM ${size}`),
  ...['2 (OS)', '3', '4', '5', '5 (OS)'].map((size) => `LRM ${size}`),
  ...['1', '5'].map((size) => `MRM ${size}`),
  ...[1, 2, 4, 5].map((size) => `Rocket Launcher ${size}`),
  ...[1, 2, 3, 4, 5, 6].map((size) => `SRM ${size}`),
  ...[1, 2, 3, 4, 5, 6].map((size) => `SRM ${size} (OS)`),
  'Narc (Compact)',
];
// EnergyWeaponHandler (:68), PPCHandler and FlamerHandler (:66). TAG does no
// damage, so its kind changes nothing.
const ENERGY = [
  'ER Medium Laser',
  'ER Medium Pulse Laser',
  'ER Micro Laser',
  'ER Small Laser',
  'ER Small Pulse Laser',
  'Flamer [BA]',
  'Heavy Flamer [BA]',
  'Heavy Small Laser',
  'Medium Laser',
  'Medium Pulse Laser',
  'Medium VSP Laser',
  'Micro Pulse Laser',
  'Small Laser',
  'Small Pulse Laser',
  'Small VSP Laser',
  'Support PPC',
  'TAG (Light)',
];
// PopUpMineLauncherHandler extends AmmoWeaponHandler (:70).
const BALLISTIC = ['Pop-up Mine'];
// WeaponHandler, BAMGHandler and BALBXHandler set no type; infantry weapons
// have none (InfantryWeaponHandler.java:502); bombs and artillery land as area
// damage; a Taser does one point, which halving leaves.
const NONE = [
  'Auto-Rifle (Modern, Generic)',
  'BA Recoilless Rifle (Heavy)',
  'BA Recoilless Rifle (Light)',
  'BA Recoilless Rifle (Medium)',
  'Battle Armor LB-X AC',
  'Battle Armor Taser',
  'Bomb Rack (Micro)',
  'Gauss Rifle [Anti-personnel Gauss Rifle]',
  'Gauss Rifle [David]',
  'Gauss Rifle [King David]',
  'Gauss Rifle [Magshot]',
  'Gauss Rifle [Tsunami]',
  'Grenade Launcher (Heavy)',
  'Grenade Launcher (Micro)',
  'Laser Rifle (Mauser 960)',
  'Laser Rifle (Mauser IIC IAS)',
  'Machine Gun (Bearhunter AC)',
  'Machine Gun (Heavy)',
  'Machine Gun (Light)',
  'Machine Gun (Medium)',
  'Mortar (Heavy)',
  'Mortar (Light)',
  'Needler (Firedrake)',
  'Plasma Rifle (Man-Portable)',
  'RISC Advanced Point Defense System',
  'Tube Artillery (BA)',
];

it('gives every squad weapon of the catalog the type of its handler', () => {
  const expected = Object.fromEntries(
    (
      [
        ['missile', MISSILE],
        ['energy', ENERGY],
        ['ballistic', BALLISTIC],
        ['none', NONE],
      ] as const
    ).flatMap(([kind, names]) => names.map((name) => [name, kind])),
  );
  const found: Record<string, string> = {};
  for (const file of catalogUnitFiles('battlearmor')) {
    let weapons;
    try {
      ({ weapons } = adapted(file, GameSide.Player, 'squad'));
    } catch {
      continue; // A file the loader refuses fights in no battle.
    }
    for (const { id, name, smallUnit } of weapons) {
      found[name] = weaponHitKind(id, name, undefined, smallUnit) ?? 'none';
    }
  }

  expect(found).toEqual(expected);
}, 30000);

/** The Atlas in armor of this type. */
function armored(type: string): CatalogUnitFile {
  const unit = readCatalogUnit(ATLAS);
  return {
    ...unit,
    armor: { ...(unit.armor as object), type },
  } as unknown as CatalogUnitFile;
}

/** A squad's weapon fired at an Atlas in this armor, and the battle it is in. */
function squadShot([file, gun]: readonly [string, RegExp], type: string) {
  const battle = catalogBattle(file, 1, armored(type));
  const weapon = battle.attacker.weapons.find(({ name }) => gun.test(name))!;
  const total = () =>
    Object.values(
      battle.session.getSession().currentState.units.target.armor,
    ).reduce((sum, points) => sum + points, 0);
  return { battle, weapon, total };
}

function armorLost(squad: readonly [string, RegExp], type: string): number {
  const { battle, weapon, total } = squadShot(squad, type);
  const before = total();
  battle.fire([weapon.id], [6, 6, 6, 5]);
  return before - total();
}

/** What the board and the computer count for the shot. */
function estimates(squad: readonly [string, RegExp], type: string) {
  const { battle, weapon } = squadShot(squad, type);
  const { units } = battle.session.getSession().currentState;
  const status = {
    ...weapon,
    ranges: { short: 6, medium: 12, long: 20, extreme: 25 },
  } as unknown as IWeaponStatus;
  return [
    weaponImpactForStatus(status, 1, units.target, units.attacker).damage,
    damageAgainst(
      weapon,
      toAIUnitState(units.target, battle.target.weapons, 4),
      toAIUnitState(units.attacker, battle.attacker.weapons, 4),
    ),
  ];
}

describe.each([
  ['machine guns', MACHINE_GUN],
  ['mortars', MORTAR],
  ['plasma rifles', PLASMA],
])("a squad's %s", (_, squad) => {
  it.each(['REACTIVE', 'BALLISTIC_REINFORCED', 'REFLECTIVE'])(
    'do on %s armor what they do on standard armor',
    (type) => {
      const standard = armorLost(squad, 'STANDARD');
      expect(standard).toBeGreaterThan(1);
      expect(armorLost(squad, type)).toBe(standard);
      expect(estimates(squad, type)).toEqual(estimates(squad, 'STANDARD'));
    },
  );
});

it("still halves a squad's missiles on reactive armor", () => {
  expect(armorLost(SRM, 'REACTIVE')).toBeLessThan(armorLost(SRM, 'STANDARD'));
});
