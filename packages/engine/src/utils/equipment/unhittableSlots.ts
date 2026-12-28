/**
 * The critical slots a critical hit cannot find: every armor and internal
 * structure type, CASE, Triple Strength Myomer and what plugs into the pilot
 * (`hittable = false`, MegaMek 48fcb2f64a1b ArmorType.java:234 and
 * MiscType.java). Its other `hittable = false` items never take a 'Mech's slot.
 * Reactive armor's slots are found all the same while the location has armor
 * (`criticalHitResolution/selection.ts`).
 */
import { ARMOR_DEFINITIONS } from '@/types/construction/ArmorType';
import { INTERNAL_STRUCTURE_DEFINITIONS } from '@/types/construction/InternalStructureType';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';

import { ARMOR_SLOTS_EQUIPMENT_ID } from './equipmentConstants';
import {
  isStandardTSMName,
  normalizeEquipmentSignalKey,
  normalizedWithoutTechPrefix,
} from './equipmentNameKeys';
import { isFrameSlotId } from './frameSlots';

/** One name for a slot, however its unit file, save or sheet spells it. */
const keyOf = (name: string): string =>
  normalizedWithoutTechPrefix(normalizeEquipmentSignalKey(name)).replace(
    /(?:is|clan)$/,
    '',
  );

const REACTIVE = 'reactive';

const FRAME_SLOTS: ReadonlySet<string> = new Set([
  ...Object.keys(vocabulary.criticalSlotMarkers).map(keyOf),
  ...[...ARMOR_DEFINITIONS, ...INTERNAL_STRUCTURE_DEFINITIONS]
    .filter(({ criticalSlots }) => criticalSlots > 0)
    .map(({ name }) => keyOf(name)),
]);

const OTHER_SLOTS: ReadonlySet<string> = new Set(
  [
    'CASE',
    'CASE Prototype',
    'CASE-P (Prototype)',
    'Prototype CASE',
    'CASE II',
    'Industrial Triple Strength Myomer',
    'Industrial TSM',
    'Prototype Triple Strength Myomer',
    'Prototype TSM',
    'BABattleMechNIU',
    'DNICockpitModification',
    'Direct Neural Interface Cockpit Modification',
    'DamageInterruptCircuit',
    'Damage Interrupt Circuit',
    'EIInterface',
    'EI Interface',
    'Enhanced Imaging Interface',
  ].map(keyOf),
);

/** Whether a critical hit rolled on a slot of this name is rolled again. */
export function isUnhittableSlotName(name: string): boolean {
  const key = keyOf(name);
  return (
    FRAME_SLOTS.has(key) ||
    OTHER_SLOTS.has(key) ||
    isStandardTSMName(name) ||
    // Older saves wrote the id of an armor or structure slot into the cell.
    isFrameSlotId(name)
  );
}

/** Whether the slot is Reactive armor. */
export function isReactiveArmorSlotName(name: string): boolean {
  return (
    keyOf(name) === REACTIVE ||
    (name.startsWith(ARMOR_SLOTS_EQUIPMENT_ID) && /reactive/i.test(name))
  );
}
