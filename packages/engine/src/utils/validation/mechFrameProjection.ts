/** The editor's leg gear and arms, as the frame rules read them. */
import type { IMechFrameFacts } from '@/types/validation/UnitValidationInterfaces';
import type { UnitState } from '@/unit-editor/unitState';
import type { ArmActuatorConfig } from '@/utils/construction/slotOperations/topology';

import { keptSourceCells } from '@/services/construction/editableMechProjection';
import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/equipmentResolution';
import { mapSerializedStructureType } from '@/types/construction/InternalStructureType';
import {
  isArmLocation,
  isLegLocation,
} from '@/types/construction/mechConfigHelpers';
import { configurationRegistry } from '@/types/construction/mechConfigRegistry';
import { TechBase } from '@/types/enums/TechBase';
import {
  frankenMekFaults,
  type IStructureSlot,
} from '@/utils/construction/frankenMek';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { INTERNAL_STRUCTURE_EQUIPMENT_ID } from '@/utils/equipment/equipmentConstants';

const TRACK_IDS: ReadonlySet<string> = new Set(['tracks', 'quadvee-wheels']);
const TRACK_NAMES: ReadonlySet<string> = new Set(['tracks', 'quadveewheels']);

/** Catalog ids and native names (EquipmentTypeLookup.java:154-164), letters only. */
const MASC_NAMES: ReadonlySet<string> = new Set([
  'masc',
  'clanmasc',
  'ismasc',
  'clmasc',
]);
const MYOMER_NAMES: ReadonlyMap<string, string> = new Map([
  ['tsm', 'Triple Strength Myomer'],
  ['istsm', 'Triple Strength Myomer'],
  // `MovementEnhancementType.TSM`, and the native name.
  ['triplestrengthmyomer', 'Triple Strength Myomer'],
  ['prototypetsm', 'Prototype Triple Strength Myomer'],
  ['prototypetriplestrengthmyomer', 'Prototype Triple Strength Myomer'],
  ['industrialtsm', 'Industrial Triple Strength Myomer'],
  ['isindustrialtsm', 'Industrial Triple Strength Myomer'],
  ['industrialtriplestrengthmyomer', 'Industrial Triple Strength Myomer'],
  ['issupercooledmyomer', 'RISC Super-Cooled Myomer'],
  ['riscsupercooledmyomer', 'RISC Super-Cooled Myomer'],
]);

const letters = (name: string): string =>
  name.toLowerCase().replace(/[^a-z]/g, '');

/**
 * List each arm's actuators and gear. An arm the design says nothing about
 * has both actuators, as the critical grid shows it (getFixedLimbSlotNames).
 */
function projectArms(
  state: Pick<UnitState, 'configuration' | 'equipment' | 'armActuators'>,
): IMechFrameFacts['arms'] {
  return configurationRegistry
    .getValidLocations(state.configuration)
    .filter(isArmLocation)
    .map((location) => {
      const actuators =
        state.armActuators?.[location as keyof ArmActuatorConfig];
      return {
        location,
        lowerArm: actuators?.lowerArm ?? true,
        hand: actuators?.hand ?? true,
        mounts: state.equipment
          .filter((mount) => mount.location === location)
          .map(({ equipmentId, name }) => ({ equipmentId, name })),
      };
    });
}

/** The kind of every structure slot in a location: those the design was loaded
 * with ("Clan Endo Steel") and no type change has replaced, then the placed ones.
 * The editor has no type of its own for prototype Endo Steel. */
function structureSlots(
  state: Pick<UnitState, 'equipment'> & Parameters<typeof keptSourceCells>[0],
): readonly IStructureSlot[] {
  const placed = `${INTERNAL_STRUCTURE_EQUIPMENT_ID}-`;
  return [
    ...keptSourceCells(state)
      .filter((cell) => cell.kind === 'structure-marker')
      .map(({ location, text }) => {
        const [, side, name = text] =
          /^(IS|Clan)\s+(.*?)(?:\s+Prototype)?$/i.exec(text) ?? [];
        const clan = side?.toLowerCase() === 'clan';
        return {
          location,
          type: mapSerializedStructureType(
            name,
            clan ? TechBase.CLAN : TechBase.INNER_SPHERE,
          ),
        };
      }),
    ...state.equipment
      .filter(({ equipmentId }) => equipmentId.startsWith(placed))
      .flatMap((mount) =>
        getSlotParts(mount).map(({ location }) => ({
          location,
          type: mount.equipmentId.slice(placed.length),
        })),
      ),
  ];
}

/** How many critical slots the structure of this design takes, with those that
 * have no place yet. */
export function structureSlotCount(
  state: Parameters<typeof structureSlots>[0],
): number {
  const unplaced = state.equipment.filter(
    ({ equipmentId, location }) =>
      !location &&
      equipmentId.startsWith(`${INTERNAL_STRUCTURE_EQUIPMENT_ID}-`),
  );
  return structureSlots(state).length + unplaced.length;
}

/**
 * Count track and talon cells per leg and name MASC and the myomers. Talons
 * are mounts; the editor does not model the tracks, MASC and most myomers a
 * design was loaded with, so those are read from the source cells it keeps. A
 * track mount counts its leg once even with no slots.
 */
export function projectMechFrame(
  state: Pick<
    UnitState,
    | 'configuration'
    | 'equipment'
    | 'enhancement'
    | 'armActuators'
    | 'bvContext'
    | 'armorType'
    | 'internalStructureType'
    | 'unrecoveredCriticalSlots'
    | 'frankenStructure'
    | 'isOmni'
    | 'tonnage'
  >,
): IMechFrameFacts {
  const cells = [
    ...(state.bvContext?.sourceOnlySlots ?? []),
    ...(state.unrecoveredCriticalSlots ?? []),
  ].map((cell) => ({
    location: cell.location,
    name: letters(parseCriticalSlotToken(cell.text).lookupToken),
  }));
  const parts = state.equipment.flatMap((mount) =>
    getSlotParts(mount).map((part) => ({ ...part, id: mount.equipmentId })),
  );
  const names = [
    ...cells.map((cell) => cell.name),
    ...state.equipment.map((mount) => letters(mount.equipmentId)),
    // A file can name its enhancement without giving it cells.
    letters(state.enhancement ?? ''),
  ];
  return {
    configuration: state.configuration,
    arms: projectArms(state),
    masc: names.some((name) => MASC_NAMES.has(name)),
    frankenFaults: frankenMekFaults(state, structureSlots(state)),
    myomers: [
      ...new Set(names.flatMap((name) => MYOMER_NAMES.get(name) ?? [])),
    ].sort(),
    legs: configurationRegistry
      .getValidLocations(state.configuration)
      .filter(isLegLocation)
      .map((location) => {
        const here = cells.filter((cell) => cell.location === location);
        const mounted = parts.filter((part) => part.location === location);
        return {
          location,
          tracks:
            here.filter((cell) => TRACK_NAMES.has(cell.name)).length +
            mounted.filter((part) => TRACK_IDS.has(part.id)).length,
          talons:
            here.filter((cell) => cell.name === 'talons').length +
            mounted
              .filter((part) => part.id === 'talons')
              .reduce((sum, part) => sum + part.slots.length, 0),
        };
      }),
  };
}
