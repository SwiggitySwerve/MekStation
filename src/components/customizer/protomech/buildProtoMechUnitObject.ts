/**
 * buildProtoMechUnitObject — protomech store → record-sheet unit object
 *
 * Pure builder mapping the protomech store's fields onto the
 * `IProtoMechRecordSheetUnitInput` shape consumed by
 * `RecordSheetService.extractData`. The `unitType` hint resolves via
 * `dispatchTargetFromUnit` to the `'protomech'` dispatch kind.
 */

import type { IProtoMechRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';
import type { ProtoMechState } from '@/unit-editor/protoMechState';
import type { IProtoMechArmorAllocation } from '@/unit-editor/protoMechState';

import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { summarizeProtoJumpEquipment } from '@/utils/construction/protomech';
import { mountedSourceQuirks } from '@/utils/serialization/designQuirks';
import { smallUnitQuirks } from '@/utils/serialization/smallUnitQuirks';

import {
  buildRecordSheetUnitIdentity,
  type RecordSheetUnitIdentityWithTonnageInput,
} from '../preview/recordSheetUnitIdentity';

/** Store fields the protomech unit-object builder reads. */
export interface ProtoMechUnitObjectInput extends RecordSheetUnitIdentityWithTonnageInput {
  source?: ProtoMechState;
  pointSize: number;
  armorByLocation: IProtoMechArmorAllocation;
  mainGunWeaponId: string | undefined;
  walkMP: number;
  jumpMP: number;
  glidingWings: boolean;
}

/**
 * Translate the store's single keyed armor map into the per-location
 * `{ current, maximum }` map the extractor expects. The store's
 * `ProtoMechLocation` enum string values are the location labels the extractor
 * reads.
 */
function toArmorByLocation(
  allocation: IProtoMechArmorAllocation,
): Partial<Record<ProtoMechLocation, { current: number; maximum: number }>> {
  const locs = Object.values(ProtoMechLocation);
  const result: Partial<
    Record<ProtoMechLocation, { current: number; maximum: number }>
  > = {};
  for (const loc of locs) {
    const points = allocation[loc] ?? 0;
    // Maximum is unknown from the store alone — use the allocated value.
    result[loc] = { current: points, maximum: points };
  }
  return result;
}

/**
 * Build the discriminated protomech unit object for the record-sheet service.
 *
 * A ProtoMech point shares one chassis design, so every proto in the point
 * carries the same store armor map. The `unitType` hint resolves to the
 * `'protomech'` dispatch kind.
 */
export function buildProtoMechUnitObject(
  input: ProtoMechUnitObjectInput,
): IProtoMechRecordSheetUnitInput {
  const source = input.source;
  const bv = source
    ? calculateBattleValueForUnit({
        unitType: source.unitType,
        editorState: source,
      })
    : undefined;
  if (source && bv?.kind !== 'protomech')
    throw new TypeError('Expected ProtoMech BV');
  const armorByLocation = toArmorByLocation(input.armorByLocation);
  const protos = Array.from({ length: input.pointSize }, (_, i) => ({
    index: i + 1,
    armorByLocation,
  }));

  return {
    ...buildRecordSheetUnitIdentity(input),
    ...mountedSourceQuirks(
      source && smallUnitQuirks(source),
      source?.equipment ?? [],
    ),
    battleValue: bv?.breakdown.final,
    isQuad: source?.chassisType === ProtoChassis.QUAD,
    hasMainGun: source?.hasMainGun,
    equipment: source?.equipment.map(({ id, equipmentId, name, location }) => ({
      id,
      equipmentId,
      name,
      location,
    })),
    // Dispatch hint — resolves to the 'protomech' kind.
    unitType: 'protomech',
    pointSize: input.pointSize,
    protos,
    mainGun: input.mainGunWeaponId,
    walkMP: input.walkMP,
    jumpMP: input.jumpMP,
    hasMyomerBooster: source?.hasMyomerBooster,
    umuMP: source && summarizeProtoJumpEquipment(source.equipment).umu,
    isGlider: source
      ? source.chassisType === ProtoChassis.GLIDER
      : input.glidingWings,
  };
}
