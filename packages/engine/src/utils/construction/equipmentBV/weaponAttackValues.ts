/**
 * Aerospace attack values: what a weapon deals at short, medium, long and
 * extreme range in aerospace combat (MegaMek 48fcb2f64 WeaponType shortAV to
 * extAV). Capital weapons keep theirs in the capital facts.
 */
import type { AirReach } from '@/types/gameplay/CombatWeaponTypes';

import type { BVWeaponLinkType } from './resolution';

import { currentEquipmentId } from './sourceLookupAliases';
import { WEAPON_ATTACK_VALUES } from './weaponAttackValues.generated';

type RangeValues = readonly [number, number, number, number];

interface IWeaponAttackValues {
  readonly values: RangeValues;
  /** What a linked Artemis adds (AeroAVModCalculator.java:55-84). */
  readonly artemis: Readonly<Partial<Record<BVWeaponLinkType, number>>>;
  /** Launchers whose value depends on the missiles loaded. */
  readonly munitions?: 'atm' | 'mml';
}

const byId: ReadonlyMap<string, IWeaponAttackValues> = new Map(
  WEAPON_ATTACK_VALUES.split(' ').map((row) => {
    const [id = '', facts = ''] = row.split(':');
    const parts = facts.split('/');
    const [short = 0, medium = 0, long = 0, extreme = 0, iv, v, proto] = parts
      .slice(0, 7)
      .map(Number);
    return [
      id,
      {
        values: [short, medium, long, extreme],
        artemis: { iv, v, proto },
        munitions: parts[7] as IWeaponAttackValues['munitions'],
      },
    ];
  }),
);

const BRACKETS = [
  'short',
  'medium',
  'long',
  'extreme',
] as const satisfies readonly AirReach[];

/**
 * The last bracket a weapon has an attack value in; the first for a launcher of
 * short- and long-range missiles, undefined for a weapon without any value.
 */
export function weaponAttackValueBracket(id: string): AirReach | undefined {
  const facts = byId.get(currentEquipmentId(id) ?? id);
  if (facts?.munitions === 'mml') return 'short';
  return facts && BRACKETS[facts.values.findLastIndex((value) => value > 0)];
}

/**
 * The attack values of `count` standard-scale weapons of one kind fired as a
 * bay; undefined for a weapon MegaMek's table does not give. An MML loads
 * short-range missiles at short range and an ATM high-explosive missiles at
 * short, extended-range ones at long and extreme range, as a battle works them
 * out (MissileBayWeaponHandler.java:231-275, ATMHandler.java:134-145).
 * MegaMekLab's bay sheet halves an ATM first, its single mounts do not.
 */
export function weaponAttackValues(
  id: string,
  count: number,
  links: readonly (BVWeaponLinkType | undefined)[] = [],
): RangeValues | undefined {
  const facts = byId.get(currentEquipmentId(id) ?? id);
  if (!facts) return undefined;
  const [short, medium, long, extreme] = facts.values;
  if (facts.munitions === 'atm') {
    const standard = short * count;
    const extended = Math.ceil(standard / 2);
    return [Math.ceil(standard * 1.5), standard, extended, extended];
  }
  const bonus = links.reduce(
    (sum, link) => sum + (link ? (facts.artemis[link] ?? 0) : 0),
    0,
  );
  const at = (value: number): number => (value > 0 ? value * count + bonus : 0);
  return [
    at(short) * (facts.munitions === 'mml' ? 2 : 1),
    at(medium),
    at(long),
    at(extreme),
  ];
}
