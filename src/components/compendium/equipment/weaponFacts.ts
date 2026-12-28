/**
 * What a weapon does, in words a player reads. The numbers are the battle's
 * own: catalog damage, `damageAtRange` for a weapon that loses power on the
 * way, and the melee formulas.
 */
import type { IEquipmentItem } from '@/types/equipment';

import { resolveCatalogDamage } from '@/services/equipment/catalogWeaponDamage';
import { formulaEvaluator } from '@/services/equipment/FormulaEvaluator';
import { VARIABLE_EQUIPMENT_FORMULAS } from '@/services/equipment/variableEquipmentFormulas';
import { plural } from '@/utils/formatting/plural';
import { mapSheetRangeText } from '@/utils/gameplay/artillery/artilleryWeapons';
import { missileRackSize } from '@/utils/gameplay/clusterWeapons/missileRack';
import { damageAtRange } from '@/utils/gameplay/damage/rangeDamage';

export type WeaponFactsSource = Pick<
  IEquipmentItem,
  'id' | 'name' | 'damage' | 'ranges' | 'variableEquipmentId'
>;

interface IWeaponDamageText {
  /** For a table cell. */
  readonly short: string;
  /** For the weapon's own page. */
  readonly full: string;
}

const LIGHTEST_MECH = 20;
const HEAVIEST_MECH = 100;

const same = (text: string): IWeaponDamageText => ({ short: text, full: text });

/** Infantry weapons do fractions of a point; two decimals are enough to read. */
const points = (damage: number): string =>
  damage.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** `", or 2 within 5 hexes"` for a launcher that is weaker inside its minimum. */
function insideMinimum(weapon: WeaponFactsSource, damage: number): string {
  const minimum = weapon.ranges?.minimum ?? 0;
  if (minimum <= 0) return '';
  const inside = damageAtRange(weapon.name, damage, minimum);
  // A weapon that loses power with distance does its full damage up close.
  return inside < damage
    ? `, or ${points(inside)} within ${plural(minimum, 'hex', 'hexes')}`
    : '';
}

function missileDamage(
  weapon: WeaponFactsSource,
  damage: string,
): IWeaponDamageText | undefined {
  const [, low, high] = damage.match(/^(?:(\d+)-)?(\d+)\/missile$/) ?? [];
  if (!high) return undefined;
  if (low) {
    // Only the multi-missile launchers have two: `mmlRounds.ts`.
    return {
      short: `${low}–${high}/missile`,
      full: `${low} per long-range missile, ${high} per short-range missile`,
    };
  }
  const rack = missileRackSize(weapon.id, weapon.name);
  const total = resolveCatalogDamage(damage, weapon.id);
  const all = rack ? `, ${total} if all ${rack} hit` : '';
  return {
    short: `${high}/missile`,
    full: `${high} per missile${all}${insideMinimum(weapon, total)}`,
  };
}

function meleeDamage(weapon: WeaponFactsSource): IWeaponDamageText | undefined {
  const formula =
    VARIABLE_EQUIPMENT_FORMULAS[weapon.variableEquipmentId ?? '']?.damage;
  if (!formula) return undefined;
  const [low, high] = [LIGHTEST_MECH, HEAVIEST_MECH].map((tonnage) =>
    points(formulaEvaluator.evaluate(formula, { tonnage })),
  );
  return {
    short: `${low}–${high}`,
    full: `${low} to ${high}, by the tonnage of the 'Mech`,
  };
}

/**
 * The damage of a weapon; undefined for equipment that is no weapon. "Special"
 * marks a weapon the catalog gives no number, such as a Narc launcher.
 */
export function weaponDamage(
  weapon: WeaponFactsSource,
): IWeaponDamageText | undefined {
  const { damage, name, ranges } = weapon;
  if (damage === undefined) return undefined;
  if (typeof damage === 'string') {
    return (
      missileDamage(weapon, damage) ?? meleeDamage(weapon) ?? same('Special')
    );
  }
  const [short, medium, long] = [
    ranges?.short,
    ranges?.medium,
    ranges?.long,
  ].map((hexes) => damageAtRange(name, damage, hexes)) as [
    number,
    number,
    number,
  ];
  // Inside the minimum the Thunderbolt's short range is still full power.
  if (long < short) {
    return {
      short: `${points(short)}/${points(medium)}/${points(long)}`,
      full: `${points(short)} short, ${points(medium)} medium, ${points(long)} long`,
    };
  }
  return {
    short: points(damage),
    full: `${points(damage)}${insideMinimum(weapon, damage)}`,
  };
}

/** The range brackets a weapon has, nearest first. */
export function weaponRanges({
  id,
  name,
  ranges,
}: WeaponFactsSource): readonly { label: string; distance: string }[] {
  if (!ranges) return [];
  const sheets = mapSheetRangeText(id, name);
  if (sheets) return [{ label: 'Long', distance: sheets }];
  return [
    { label: 'Minimum', hexes: ranges.minimum },
    { label: 'Short', hexes: ranges.short },
    { label: 'Medium', hexes: ranges.medium },
    { label: 'Long', hexes: ranges.long },
  ]
    .filter(({ hexes }) => hexes > 0)
    .map(({ label, hexes }) => ({
      label,
      distance: plural(hexes, 'hex', 'hexes'),
    }));
}

/**
 * `"3/6/9"`: the short, medium and long range of a table row in hexes, or the
 * map sheets of artillery.
 */
export function weaponRangeText({
  id,
  name,
  ranges,
}: WeaponFactsSource): string | undefined {
  if (!ranges || ranges.long <= 0) return undefined;
  const sheets = mapSheetRangeText(id, name);
  if (sheets) return sheets;
  return [ranges.short, ranges.medium, ranges.long]
    .map((hexes) => hexes || '–')
    .join('/');
}

/**
 * A weight, size or price; undefined where it depends on the unit that mounts
 * the item, which the catalog writes as 0.
 */
export function fixedAmount(
  amount: number | undefined,
  item: Pick<IEquipmentItem, 'variableEquipmentId'>,
): number | undefined {
  return amount === 0 && item.variableEquipmentId ? undefined : amount;
}
