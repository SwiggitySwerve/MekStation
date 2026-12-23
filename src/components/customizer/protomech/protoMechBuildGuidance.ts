/**
 * ProtoMech build guidance: the editor's live rule results, each with the
 * control that corrects it. The checks are the owners the Structure, Armor,
 * Main Gun and Equipment tabs already show (VAL-PROTO-*, the pinned armor
 * and placement rules, and the single-unit weight assessment).
 *
 * @spec openspec/specs/protomech-unit-system/spec.md
 * @spec openspec/specs/multi-unit-tabs/spec.md
 */

import type { ProtoMechState } from '@/stores/protoMechState';

import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { ValidationCategory } from '@/types/validation/rules/ValidationRuleInterfaces';
import {
  computeProtoWeightBreakdown,
  getProtoArmorErrors,
  getProtoMainGunTopologyError,
  getProtoPlacementErrors,
  validateProtoMP,
  validateProtoTonnage,
} from '@/utils/construction/protomech';
import { getProtoArmorSlotErrors } from '@/utils/construction/protomech/mainGun';
import { getProtoOverweightError } from '@/utils/construction/protomech/validation';

import type {
  IFamilyBuildField,
  IFamilyBuildIssue,
} from '../shared/familyBuildGuidance';

import { protoArmorTypeCode } from './ProtoMechStructureTab.logic';

export type ProtoMechGuidanceInput = Pick<
  ProtoMechState,
  | 'tonnage'
  | 'chassisType'
  | 'hasMainGun'
  | 'armorByLocation'
  | 'structureByLocation'
  | 'armorType'
  | 'equipment'
  | 'walkMP'
  | 'jumpMP'
  | 'engineRating'
  | 'year'
>;

/** Controls in the ProtoMech tabs (`PROTOMECH_TABS`). */
export const PROTO_FIELDS = {
  tonnage: {
    tabId: 'structure',
    tabLabel: 'Structure',
    fieldLabel: 'Tonnage',
    selector: '[data-build-field="proto-tonnage"]',
  },
  movement: {
    tabId: 'structure',
    tabLabel: 'Structure',
    fieldLabel: 'Movement',
    selector: 'input[aria-label="Walk MP"]',
  },
  armorPoints: {
    tabId: 'armor',
    tabLabel: 'Armor',
    fieldLabel: 'Armor points',
    selector: '[id^="proto-armor-points-"]',
  },
  armorType: {
    tabId: 'armor',
    tabLabel: 'Armor',
    fieldLabel: 'Armor type',
    selector: '#proto-armor-type',
  },
  mainGun: {
    tabId: 'mainGun',
    tabLabel: 'Main Gun',
    fieldLabel: 'Main Gun mount',
    selector: 'input[aria-label="Main Gun mount"]',
  },
  placement: {
    tabId: 'equipment',
    tabLabel: 'Equipment',
    fieldLabel: 'Mounted equipment',
    selector: 'select[aria-label^="Location of "]',
  },
} as const satisfies Record<string, IFamilyBuildField>;

function errors(
  messages: readonly string[],
  ruleId: string,
  category: ValidationCategory,
  field: IFamilyBuildField,
  suggestion: string,
): IFamilyBuildIssue[] {
  return messages.map((message) => ({
    ruleId,
    severity: 'error',
    category,
    message,
    suggestion,
    field,
  }));
}

export function getProtoMechBuildGuidance(
  state: ProtoMechGuidanceInput,
): IFamilyBuildIssue[] {
  const quad = state.chassisType === ProtoChassis.QUAD;
  const placements = state.equipment.map((mount) => ({
    equipmentId: mount.equipmentId,
    location: mount.location,
  }));
  const armorType = protoArmorTypeCode(state.armorType);
  const weight = computeProtoWeightBreakdown({
    weightPerUnit: state.tonnage,
    engineRating: state.engineRating,
    armorType: state.armorType,
    hasMainGun: state.hasMainGun,
    armorByLocation: state.armorByLocation,
    equipment: state.equipment,
    metadata: { year: state.year },
  });
  const overweight = getProtoOverweightError(weight.minimum, state.tonnage);
  const topology = getProtoMainGunTopologyError(
    state.hasMainGun,
    state.equipment.map((mount) => mount.location),
    state.armorByLocation[ProtoMechLocation.MAIN_GUN] ?? 0,
  );
  return [
    ...errors(
      validateProtoTonnage(state).findings.map((f) => f.message),
      'VAL-PROTO-TONNAGE',
      ValidationCategory.CONSTRUCTION,
      PROTO_FIELDS.tonnage,
      'Choose a tonnage from 2 to 15 t.',
    ),
    ...errors(
      overweight ? [overweight] : [],
      'VAL-PROTO-WEIGHT',
      ValidationCategory.WEIGHT,
      PROTO_FIELDS.tonnage,
      'Raise the tonnage, or remove armor or equipment.',
    ),
    ...errors(
      validateProtoMP({
        tonnage: state.tonnage,
        walkMP: state.walkMP,
        jumpMP: state.jumpMP,
        chassisType: state.chassisType,
        equipmentPlacements: placements,
      }).findings.map((f) => f.message),
      'VAL-PROTO-MP',
      ValidationCategory.MOVEMENT,
      PROTO_FIELDS.movement,
      'Adjust walk or jump MP.',
    ),
    ...errors(
      getProtoArmorErrors(
        state.tonnage,
        state.chassisType,
        state.hasMainGun,
        state.structureByLocation,
        state.armorByLocation,
      ),
      'VAL-PROTO-ARMOR',
      ValidationCategory.ARMOR,
      PROTO_FIELDS.armorPoints,
      'Lower the armor allocation.',
    ),
    ...errors(
      getProtoArmorSlotErrors(state.tonnage, quad, armorType, state.equipment),
      'VAL-PROTO-ARMOR-SLOTS',
      ValidationCategory.SLOTS,
      PROTO_FIELDS.armorType,
      'Choose standard armor or free a slot.',
    ),
    ...errors(
      topology ? [topology] : [],
      'VAL-PROTO-MAIN-GUN',
      ValidationCategory.EQUIPMENT,
      PROTO_FIELDS.mainGun,
      'Mount the Main Gun or move its equipment.',
    ),
    ...errors(
      getProtoPlacementErrors(state.tonnage, quad, placements),
      'VAL-PROTO-MAIN-GUN',
      ValidationCategory.EQUIPMENT,
      PROTO_FIELDS.placement,
      'Move or remove this equipment.',
    ),
  ];
}
