/**
 * Maps infantry sheet data to its template texts. The platoon pip grid is
 * drawn separately, from `pipCounts`.
 */

import type {
  IInfantryFieldGunSheet,
  IInfantryRecordSheetData,
} from '@/types/printing';

import { secondaryWeaponCount } from '@/utils/construction/infantry/platoonComposition';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { TextBindings } from '../templateRecordSheetRenderer';

import { formatSheetBattleValue } from '../battleValueText';
import {
  INFANTRY_MAX_TROOPERS,
  INFANTRY_TEMPLATE_IDS,
} from '../templateElementIds';
import { generateDamageRow, getDamagePerTrooper } from './infantryDamage';
import { infantryMovementLines } from './movement';

export interface InfantryPipCounts {
  /** Total platoon trooper count — the platoon pip-grid size. */
  readonly platoonSize: number;
}

/** The result of binding an infantry platoon to its canonical template. */
export interface InfantryBindings {
  /** Text injections keyed by template element ID (incl. the damage row). */
  readonly texts: TextBindings;
  /**
   * The typed platoon pip-count contract. Consumed directly by the
   * `layoutInfantryPlatoonPipGrid` pip-engine helper — infantry does not
   * use the Wave-1 `PipFill` per-location model.
   */
  readonly pipCounts: InfantryPipCounts;
  /** Notes-block lines: one per unresolved weapon, naming it. */
  readonly notes: readonly string[];
  /** The second line and both its labels start hidden on the template. */
  readonly visibleIds: readonly string[];
}

/** What a damage slot prints when the damage per trooper is unknown. */
const UNKNOWN_DAMAGE_TEXT = '-';

/** What a sheet prints when platoon transport weight is unavailable. */
export const TRANSPORT_WEIGHT_UNAVAILABLE_TEXT = 'unavailable';

/**
 * Format platoon transport weight for the infantry record sheet
 * (`PrintInfantry.java:128` at `megameklab@62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 * `String.format("%.1f tons", infantry.getWeight())`).
 * Non-finite or non-positive values print `'unavailable'`, never `'0.0 tons'`
 * or raw binary64 tails.
 */
export function formatInfantrySheetTransportWeight(tonnage: number): string {
  if (!Number.isFinite(tonnage) || tonnage <= 0) {
    return TRANSPORT_WEIGHT_UNAVAILABLE_TEXT;
  }
  return `${tonnage.toFixed(1)} tons`;
}

/**
 * Compute the platoon pip counts for an infantry platoon.
 *
 * The pip-grid size is the platoon's total trooper count.
 */
export function computeInfantryPipCounts(
  data: IInfantryRecordSheetData,
): InfantryPipCounts {
  return { platoonSize: Math.max(0, data.platoonSize) };
}

/**
 * Compute the platoon's damage-per-trooper value from its primary and
 * secondary weapons, using the Phase-1 verbatim MegaMek formula.
 *
 * `squadSize` is the platoon's per-squad trooper count
 * (`platoonComposition.troopersPerSquad`); `secondaryWeaponsPerSquad` is
 * the count of secondary weapons carried per squad. The first secondary
 * weapon (if any) supplies the secondary damage input — mirroring
 * MegaMek `Infantry`, which models a single `secondaryWeapon`.
 */
export function computeDamagePerTrooper(
  data: IInfantryRecordSheetData,
): number | undefined {
  const squadSize = Math.max(1, data.platoonComposition.troopersPerSquad);
  const firstSecondary = data.secondaryWeapons[0];
  // An unresolved weapon has no damage: the formula has no answer, not 0.
  if (data.primaryWeapon.unresolved || firstSecondary?.unresolved)
    return undefined;
  // Secondary weapons per squad: an explicit `count`, else derived from
  // the per-trooper ratio (1 secondary per `perTrooperRatio` troopers).
  let secondaryWeaponsPerSquad = 0;
  if (firstSecondary) {
    secondaryWeaponsPerSquad =
      firstSecondary.count ??
      (firstSecondary.perTrooperRatio > 0
        ? secondaryWeaponCount(squadSize, firstSecondary.perTrooperRatio)
        : 0);
  }
  return getDamagePerTrooper({
    primaryWeaponDamage: data.primaryWeapon.infantryDamage,
    secondaryWeaponDamage: firstSecondary?.infantryDamage,
    squadSize,
    secondaryWeaponsPerSquad,
  });
}

/**
 * Bind an infantry platoon to its canonical template.
 *
 * Produces header / movement / weapon / crew text injections, the
 * `damage_1`..`damage_30` row computed via the damage-per-trooper
 * formula, and the typed platoon pip-count contract. Only catalogued
 * template IDs are referenced.
 */
export function bindInfantry(data: IInfantryRecordSheetData): InfantryBindings {
  const { header } = data;
  const pipCounts = computeInfantryPipCounts(data);
  const [primary, secondary] = infantryMovementLines(data);
  const perTrooper = computeDamagePerTrooper(data);
  const damageRow =
    perTrooper === undefined ? undefined : generateDamageRow(perTrooper);

  // --- Text bindings (catalogued IDs only) ---
  const texts: Record<string, string> = {
    [INFANTRY_TEMPLATE_IDS.type]: composeUnitName(header.chassis, header.model),
    [INFANTRY_TEMPLATE_IDS.role]: header.role ?? '',
    [INFANTRY_TEMPLATE_IDS.bv]: formatSheetBattleValue(header.battleValue),
    [INFANTRY_TEMPLATE_IDS.armorKit]: data.armorKit,
    [INFANTRY_TEMPLATE_IDS.transportWt]: formatInfantrySheetTransportWeight(
      header.tonnage,
    ),
    [INFANTRY_TEMPLATE_IDS.mp1]: primary.mp,
    [INFANTRY_TEMPLATE_IDS.movementMode1]: primary.mode,
    [INFANTRY_TEMPLATE_IDS.gunnerySkill0]: String(data.gunnery),
    [INFANTRY_TEMPLATE_IDS.pilotingSkill0]: String(data.antiMech),
  };

  const visibleIds: string[] = [];
  if (secondary) {
    const { mp2, movementMode2, mp2Label, movementMode2Label } =
      INFANTRY_TEMPLATE_IDS;
    texts[mp2] = secondary.mp;
    texts[movementMode2] = secondary.mode;
    visibleIds.push(mp2, movementMode2, mp2Label, movementMode2Label);
  }

  // Damage row — `damage_1`..`damage_30` = round(perTrooper * j).
  for (let slot = 1; slot <= INFANTRY_MAX_TROOPERS; slot++) {
    const value = damageRow?.[slot - 1];
    texts[`${INFANTRY_TEMPLATE_IDS.damagePrefix}${slot}`] =
      value === undefined ? UNKNOWN_DAMAGE_TEXT : String(value);
  }

  // Field gun block — bound only when the platoon fields crew-served guns.
  // The template has one row, so each column lists the kinds in turn.
  if (data.fieldGuns.length > 0) {
    // The template ships the row hidden (PrintInfantry.java:376).
    visibleIds.push(INFANTRY_TEMPLATE_IDS.fieldGunColumns);
    const column = (
      read: (gun: IInfantryFieldGunSheet) => string | number | undefined,
    ): string => data.fieldGuns.map((gun) => read(gun) ?? '-').join(', ');
    texts[INFANTRY_TEMPLATE_IDS.fieldGunType] = column((gun) => gun.name);
    texts[INFANTRY_TEMPLATE_IDS.fieldGunQty] = column((gun) => gun.count);
    texts[INFANTRY_TEMPLATE_IDS.fieldGunDmg] = column((gun) => gun.damage);
    // Unknown ranges print as dashes, like unknown damage.
    texts[INFANTRY_TEMPLATE_IDS.fieldGunShort] = column(
      (gun) => gun.shortRange,
    );
    texts[INFANTRY_TEMPLATE_IDS.fieldGunMed] = column((gun) => gun.mediumRange);
    texts[INFANTRY_TEMPLATE_IDS.fieldGunLong] = column((gun) => gun.longRange);
    // No minimum prints as a dash (PrintInfantry.java:413-417).
    texts[INFANTRY_TEMPLATE_IDS.fieldGunMinRange] = column(
      (gun) => gun.minimumRange || undefined,
    );
    texts[INFANTRY_TEMPLATE_IDS.fieldGunAmmo] = column((gun) => gun.ammoRounds);
    texts[INFANTRY_TEMPLATE_IDS.fieldGunCrew] = column((gun) => gun.crew);
  }

  const notes = [data.primaryWeapon, ...data.secondaryWeapons].flatMap(
    (weapon) => (weapon.unresolved ? [weapon.unresolved] : []),
  );

  return { texts, pipCounts, notes, visibleIds };
}
