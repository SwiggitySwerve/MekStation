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

const byId = new Map<string, IFrameSlotKind>();
for (const [token, marker] of Object.entries(vocabulary.criticalSlotMarkers)) {
  const structure = INTERNAL_STRUCTURE_DEFINITIONS.find((definition) =>
    matches(definition, marker),
  );
  const armor = ARMOR_DEFINITIONS.find((definition) =>
    matches(definition, marker),
  );
  const [template] =
    marker.kind === 'structure-marker'
      ? structure
        ? createInternalStructureEquipmentList(structure.type)
        : []
      : armor
        ? createArmorEquipmentList(armor.type)
        : [];
  if (template) byId.set(template.equipmentId, { token, template });
}

/** One slot item of this id, as its owner makes it; undefined for others. */
export function frameSlotTemplate(
  equipmentId: string,
): IMountedEquipmentInstance | undefined {
  return byId.get(equipmentId)?.template;
}

/** The name a unit file gives a cell of this slot item. */
export function frameSlotToken(equipmentId: string): string | undefined {
  return byId.get(equipmentId)?.token;
}

const tokenByName = new Map(
  Array.from(byId.values(), ({ token, template }) => [template.name, token]),
);

/** The marker of a cell that older saves wrote with the item's own name. */
export function frameSlotTokenByName(name: string): string | undefined {
  return tokenByName.get(name);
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
