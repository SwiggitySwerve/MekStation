import { EquipmentCategory } from '@/types/equipment';
import { getNativeAmmoBVGroup } from '@/utils/construction/battleValueAmmo';
import { parsePipeSeparatedCritEntry } from '@/utils/physical/criticalSlotUtils';

/**
 * Two ammunition bins in one critical slot of a superheavy 'Mech, written
 * `X Ammo|X Ammo`. MegaMek reads one mount from each half and accepts only
 * ammunition of one type (MtfFile.java:1044-1049 and 1130-1150, 48fcb2f64).
 */
interface IPairableMount {
  readonly equipmentId: string;
  readonly category: EquipmentCategory;
  readonly criticalSlots: number;
}

export function canShareSuperheavySlot(
  first: IPairableMount,
  second: IPairableMount,
): boolean {
  const type = (item: IPairableMount) =>
    getNativeAmmoBVGroup(item.equipmentId)?.split(':')[0] ?? item.equipmentId;
  return (
    [first, second].every(
      (item) =>
        item.category === EquipmentCategory.AMMUNITION &&
        item.criticalSlots === 1,
    ) && type(first) === type(second)
  );
}

/** Marks such as `(OMNIPOD)` stand after the pair and describe the slot. */
const SLOT_MARKS = /(?:\s*\((?:OMNIPOD|ARMORED|T|R|Rear)\))+\s*$/i;

/** The slot text of each half, both with the marks of the slot. */
export function pairedSlotTexts(slotText: string): readonly string[] {
  const marks = SLOT_MARKS.exec(slotText)?.[0] ?? '';
  return parsePipeSeparatedCritEntry(slotText.replace(SLOT_MARKS, '')).map(
    (name) => name + marks,
  );
}

/** Add a second bin to the text of a slot that already holds one. */
export function joinPairedSlotTexts(first: string, second: string): string {
  return `${first.replace(SLOT_MARKS, '')}|${second}`;
}
