/**
 * Conventional Infantry family — template bindings.
 *
 * Pure function mapping an `IInfantryRecordSheetData` to the
 * `{ texts, pips, pipCounts }` structure consumed by the templated
 * render path. Text targets are keyed against the Phase-0
 * `INFANTRY_TEMPLATE_IDS` catalog; the typed `PipCounts` contract
 * carries the platoon trooper count, and the damage row is computed via
 * the Phase-1 damage-per-trooper formula module.
 *
 * The infantry sheet's pips are NOT per-location single-region groups
 * (the Wave-1 `PipFill` model) — they are a single platoon grid.
 * `pips` is therefore the typed `PipCounts` structure the
 * `layoutInfantryPlatoonPipGrid` pip-engine helper consumes directly;
 * the dispatch wrapper hands it straight to that helper rather than
 * through the shared `applyPips` path.
 *
 * No I/O, no DOM, no asset access — a deterministic pure function.
 *
 * @spec openspec/changes/add-templated-infantry-battlearmor-record-sheets/specs/record-sheet-export/spec.md
 *   (Requirement: Infantry and Battle Armor Record Sheet Adapters)
 */

import type { IInfantryRecordSheetData } from '@/types/printing';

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

/**
 * Platoon pip counts for a conventional infantry platoon — the typed
 * fidelity-gate contract.
 *
 * `platoonSize` is the total trooper count; the infantry platoon pip
 * grid renders exactly that many pip markers, and the fidelity gate
 * asserts the rendered count equals it.
 */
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
  readonly pips: InfantryPipCounts;
  /** Alias of `pips` — the fidelity-gate input (mirrors Wave-1 naming). */
  readonly pipCounts: InfantryPipCounts;
  /**
   * The per-trooper-count damage row — 30 integers, `DAMAGE+j` for `j`
   * in `1..30`. Exposed for test assertions; the values are also bound
   * into `texts` against the `damage_1`..`damage_30` IDs. Absent when a
   * weapon in the formula is unresolved: every slot then prints `-`.
   */
  readonly damageRow: readonly number[] | undefined;
  /** Notes-block lines: one per unresolved weapon, naming it. */
  readonly notes: readonly string[];
  /** The second line and both its labels start hidden on the template. */
  readonly visibleIds: readonly string[];
}

/** What a damage slot prints when the damage per trooper is unknown. */
export const UNKNOWN_DAMAGE_TEXT = '-';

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
  if (data.fieldGun) {
    texts[INFANTRY_TEMPLATE_IDS.fieldGunType] = data.fieldGun.name;
    texts[INFANTRY_TEMPLATE_IDS.fieldGunQty] = String(data.fieldGun.count);
    texts[INFANTRY_TEMPLATE_IDS.fieldGunDmg] = String(data.fieldGun.damage);
    // Unknown ranges print as dashes, like unknown damage.
    texts[INFANTRY_TEMPLATE_IDS.fieldGunShort] = String(
      data.fieldGun.shortRange ?? '-',
    );
    texts[INFANTRY_TEMPLATE_IDS.fieldGunMed] = String(
      data.fieldGun.mediumRange ?? '-',
    );
    texts[INFANTRY_TEMPLATE_IDS.fieldGunLong] = String(
      data.fieldGun.longRange ?? '-',
    );
  }

  const notes = [data.primaryWeapon, ...data.secondaryWeapons].flatMap(
    (weapon) => (weapon.unresolved ? [weapon.unresolved] : []),
  );

  return { texts, pips: pipCounts, pipCounts, damageRow, notes, visibleIds };
}
