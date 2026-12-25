/**
 * The critical slots an armor or internal structure type takes, such as Endo
 * Steel or Ferro-Fibrous. `createInternalStructureEquipmentList` and
 * `createArmorEquipmentList` own how many there are and what each one is. This
 * module ties their items to the marker names of a unit file.
 */
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import {
  ARMOR_DEFINITIONS,
  type ArmorTypeEnum,
} from '@/types/construction/ArmorType';
import {
  INTERNAL_STRUCTURE_DEFINITIONS,
  type InternalStructureType,
} from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';

import { createArmorEquipmentList } from './armorSlotUtils';
import {
  ARMOR_SLOTS_EQUIPMENT_ID,
  INTERNAL_STRUCTURE_EQUIPMENT_ID,
} from './equipmentConstants';
import { createInternalStructureEquipmentList } from './internalStructureSlotUtils';

/** Whether an equipment id is a slot of the armor or structure type. */
export function isFrameSlotId(equipmentId: string): boolean {
  return (
    equipmentId.startsWith(INTERNAL_STRUCTURE_EQUIPMENT_ID) ||
    equipmentId.startsWith(ARMOR_SLOTS_EQUIPMENT_ID)
  );
}

interface IFrameSlotKind {
  /** The marker MegaMek files spell in each cell. */
  readonly token: string;
  readonly template: IMountedEquipmentInstance;
}

/** The definition and tech base a marker names; its Clan twin has a suffix. */
function matches(
  definition: { readonly name: string; readonly techBase: TechBase },
  marker: { readonly material: string; readonly techBase: string },
): boolean {
  return (
    definition.techBase ===
      (marker.techBase === 'CLAN' ? TechBase.CLAN : TechBase.INNER_SPHERE) &&
    (definition.name === marker.material ||
      definition.name === `${marker.material} (Clan)`)
  );
}

interface IFrameSlotKinds {
  readonly byId: ReadonlyMap<string, IFrameSlotKind>;
  readonly byName: ReadonlyMap<string, IFrameSlotKind>;
}

let kinds: IFrameSlotKinds | undefined;

/** Every marked slot item by its id and its name, made on first use. */
function frameSlotKinds(): IFrameSlotKinds {
  if (kinds) return kinds;
  const byId = new Map<string, IFrameSlotKind>();
  const byName = new Map<string, IFrameSlotKind>();
  for (const [token, marker] of Object.entries(
    vocabulary.criticalSlotMarkers,
  )) {
    const structure = INTERNAL_STRUCTURE_DEFINITIONS.find((definition) =>
      matches(definition, marker),
    );
    const armor = ARMOR_DEFINITIONS.find((definition) =>
      matches(definition, marker),
    );
    const [template] =
      marker.kind === 'structure-marker'
        ? createFrameSlots(marker.kind, {
            internalStructureType: structure?.type,
          })
        : createFrameSlots('armor-marker', { armorType: armor?.type });
    if (!template) continue;
    byId.set(template.equipmentId, { token, template });
    byName.set(template.name, { token, template });
  }
  kinds = { byId, byName };
  return kinds;
}

/** One slot item of this id, as its owner makes it; undefined for others. */
export function frameSlotTemplate(
  equipmentId: string,
): IMountedEquipmentInstance | undefined {
  return frameSlotKinds().byId.get(equipmentId)?.template;
}

/** Whether each of these slot items has a place of its own, as Stealth's do. */
export function hasFixedFrameSlots(equipmentId: string): boolean {
  return frameSlotTemplate(equipmentId)?.location !== undefined;
}

/** The name a unit file gives a cell of this slot item. */
export function frameSlotToken(equipmentId: string): string | undefined {
  return frameSlotKinds().byId.get(equipmentId)?.token;
}

const withoutTechBase = (token: string): string =>
  token.replace(/^(IS|Clan) /, '');

/**
 * The name MegaMekLab prints for this slot item: its tech base stands there
 * only on a mixed-tech unit of the other base (PrintMek.formatCritName).
 */
export function frameSlotSheetName(
  equipmentId: string,
  unit: { readonly isClan: boolean; readonly isMixed: boolean },
): string | undefined {
  const token = frameSlotToken(equipmentId);
  if (!token) return undefined;
  const isClanItem = token.startsWith('Clan ');
  const name = withoutTechBase(token);
  return unit.isMixed && unit.isClan !== isClanItem
    ? `${name} [${isClanItem ? 'Clan' : 'IS'}]`
    : name;
}

/** Whether a printed slot name is that of an armor or structure type. */
export function isFrameSlotSheetName(name: string): boolean {
  const bare = name.replace(/ \[(IS|Clan)\]$/, '');
  return [...frameSlotKinds().byId.values()].some(
    ({ token }) => withoutTechBase(token) === bare,
  );
}

/** The marker of a cell that older saves wrote with the item's own name, or
 * with its id once they had opened such a save as unknown equipment. */
export function frameSlotTokenByName(name: string): string | undefined {
  const { byId, byName } = frameSlotKinds();
  return (byName.get(name) ?? byId.get(name))?.token;
}

/** Every slot item the selected type takes, none of them placed by a user. */
export function createFrameSlots(
  kind: 'armor-marker' | 'structure-marker',
  types: {
    readonly armorType?: ArmorTypeEnum;
    readonly internalStructureType?: InternalStructureType;
  },
): readonly IMountedEquipmentInstance[] {
  if (kind === 'armor-marker')
    return types.armorType ? createArmorEquipmentList(types.armorType) : [];
  return types.internalStructureType
    ? createInternalStructureEquipmentList(types.internalStructureType)
    : [];
}
