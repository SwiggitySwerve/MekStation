/** How many shots a battle armor ammunition bin holds. */

import type { IBattleArmorMountedEquipment } from '@/types/unit/PersonnelInterfaces';

import { getAmmunitionEntry } from '@/utils/construction/equipmentBVResolver';

import {
  NUM_SHOTS_PER_CRIT,
  NUM_SHOTS_PER_CRIT_TA,
} from './sourceCriticalRules';
import { parseBattleArmorEquipmentLine } from './sourceEquipment';

type Bin = Pick<
  IBattleArmorMountedEquipment,
  'equipmentId' | 'name' | 'sourceRow'
>;

/**
 * The shots of a bin and the counts it can be set to; nothing for other items.
 * MegaMekLab offers the count of the round's type and up to four, and for tube
 * artillery up to eight in steps of two (BABuildView.java:323-344, 62bf193). A
 * count from a file stays among the choices.
 */
export function battleArmorBinShots(
  bin: Bin,
): { readonly shots: number; readonly choices: readonly number[] } | undefined {
  const line = parseBattleArmorEquipmentLine(bin.equipmentId, 0);
  const record =
    getAmmunitionEntry(line.equipName) ??
    getAmmunitionEntry(parseBattleArmorEquipmentLine(bin.name, 0).equipName);
  const first = record?.shotsPerTon;
  if (!record || !first) return undefined;
  const shots =
    line.shots ?? parseBattleArmorEquipmentLine(bin.name, 0).shots ?? first;
  const isTube = record.id === 'isbatubeartilleryammo-registry';
  const most = isTube ? NUM_SHOTS_PER_CRIT_TA : NUM_SHOTS_PER_CRIT;
  const choices = new Set([shots]);
  for (let count = first; count <= most; count += isTube ? 2 : 1)
    choices.add(count);
  return { shots, choices: Array.from(choices).sort((a, b) => a - b) };
}

/**
 * The bin with another count. The export reads the count of a mount from a file
 * out of its name, and that of an added mount out of its id.
 */
export function withBattleArmorBinShots<T extends Bin>(
  bin: T,
  shots: number,
): T {
  const counted = (line: string) =>
    `${line.replace(/:Shots-?\d+#/, '')}:Shots${shots}#`;
  return {
    ...bin,
    equipmentId: counted(bin.equipmentId),
    name: bin.sourceRow === null ? bin.name : counted(bin.name),
  };
}
