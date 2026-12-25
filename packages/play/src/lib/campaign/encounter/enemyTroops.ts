/**
 * The infantry and battle armor an enemy vehicle brings, after MekHQ e7adc2c
 * (AtBDynamicScenarioFactory.java:2657-2905): each troop space is filled from
 * the enemy's own tables with one unit for every three tons, as long as a foot
 * platoon still fits. They start inside (`ridesIn`).
 *
 * Differences: MekHQ trims a platoon to a squad for a space of less than three
 * tons, which stays empty here, since a unit is always a whole design; a VTOL
 * or WiGE brings nobody, where MekHQ gives a VTOL paratroopers; and nobody
 * rides on the outside of an OmniVehicle.
 */
import type { IRATEntry } from '@/constants/scenario/rats/ratTypes';
import type { IUnitTable } from '@/lib/campaign/factionUnitTables';

import { selectUnitFromRAT } from '@/constants/scenario/rats';
import { troopSpaceOf } from '@/constants/scenario/rats/factionForces';
import { itemAt } from '@/utils/indexed';

/** The tons a foot platoon needs (IUnitGenerator.java:75). */
const FOOT_PLATOON = 3;
/** Battle armor instead of a platoon on 2D6, by equipment rating F to A* (:169). */
const BATTLE_ARMOR_ROLLS = [12, 10, 8, 6, 4, 2];

export interface IEnemyTroopTables {
  /** Empty where people on foot would die. */
  readonly infantry: IUnitTable;
  readonly battleArmor: IUnitTable;
}

/** The troops of one vehicle; none for a unit without troop space. */
export function drawTroops(
  unitRef: string,
  tables: IEnemyTroopTables,
  /** The enemy's equipment rating, 0 (F) to 5 (A*). */
  equipment: number,
  random: () => number,
): readonly IRATEntry[] {
  const die = (): number => 1 + Math.floor(random() * 6);
  const pick = (table: IUnitTable, tons: number): IRATEntry | undefined => {
    const entries = table.entries.filter(({ tonnage }) => tonnage <= tons);
    return entries.length > 0
      ? selectUnitFromRAT({ entries }, undefined, random)
      : undefined;
  };
  return troopSpaceOf(unitRef).flatMap((space) => {
    const troops: IRATEntry[] = [];
    let left = space;
    const most = Math.floor(space / FOOT_PLATOON);
    while (troops.length < most && left >= FOOT_PLATOON) {
      const armored =
        die() + die() >=
        itemAt(
          BATTLE_ARMOR_ROLLS,
          Math.min(equipment, BATTLE_ARMOR_ROLLS.length - 1),
        );
      const drawn =
        (armored ? pick(tables.battleArmor, left) : undefined) ??
        pick(tables.infantry, left);
      if (!drawn) break;
      troops.push(drawn);
      left -= drawn.tonnage;
    }
    return troops;
  });
}
