import type { TechBase } from '@/types/enums/TechBase';
import type { ISupportVehicle } from '@/types/unit/VehicleInterfaces';
import type { SupportRegistryMass } from '@/utils/construction/vehicle/supportPayload';

import { getNativeWeightLookupToken } from '@/utils/construction/equipmentBV/normalization';
import { isRegistryEquipment } from '@/utils/construction/equipmentBVCatalogData';
import { computeSupportVehicleWeight } from '@/utils/construction/vehicle/supportWeight';
import { isValidWeight } from '@/utils/physical/weightUtils';
import {
  type IUnitOverweightContext,
  assessUnitWeight,
  unitOverweightErrors,
} from '@/utils/validation/unitWeight';

import { mapTechBaseMode } from '../unitLoaderService/componentMappers';
import { resolveEquipmentId } from '../unitLoaderService/equipmentResolution';

/**
 * The service-side lookup the pure support payload rule is given: pinned mass
 * for a raw BLK mount token that the unit loader resolves to a Java-derived
 * registry entry (`lrt-10-registry`, 5 t). The BV catalog matches some of those
 * tokens by name to legacy stubs whose mass is not pinned (`lrtorpedo10`, 2.5 t
 * against Java 5). Registry entries carry the pinned mass; the stubs do not. A
 * definition outside the registry (cargo, flail, wrecking ball) is not
 * authoritative for mass here, so the BV entry keeps answering for it.
 */
export function createSupportRegistryMass(
  techBase: TechBase,
): SupportRegistryMass {
  const mode = mapTechBaseMode(techBase);
  return (equipmentId, name) => {
    const { equipmentDef } = resolveEquipmentId(
      getNativeWeightLookupToken(equipmentId),
      techBase,
      mode,
      undefined,
      name,
    );
    return equipmentDef !== undefined &&
      isRegistryEquipment(equipmentDef.id) &&
      equipmentDef.weight !== undefined
      ? equipmentDef.weight
      : undefined;
  };
}

/** Resolve the same authoritative mount masses on load and after an edit. */
export function measureSupportVehicle(
  unit: ISupportVehicle,
): ReturnType<typeof computeSupportVehicleWeight> {
  return computeSupportVehicleWeight(
    unit,
    createSupportRegistryMass(unit.techBase),
  );
}

function resolveSupportCharge(
  unit: ISupportVehicle,
): { charge: number; error?: never } | { charge?: never; error: string } {
  const { charged, unresolved } = measureSupportVehicle(unit);
  if (unresolved.length === 0 && isValidWeight(charged))
    return { charge: charged };
  const reason = unresolved.join(', ') || 'invalid component weight';
  return { error: 'Construction weight unavailable: ' + reason };
}

/** Only a complete measurement satisfies the number-only handler API. */
export function supportVehicleCharge(unit: ISupportVehicle): number {
  const measurement = resolveSupportCharge(unit);
  if (measurement.error !== undefined) throw new Error(measurement.error);
  return measurement.charge;
}

/** An edit can change the mounts before the reported weight is refreshed. */
export function supportVehicleWeightErrors(
  unit: ISupportVehicle,
  context: IUnitOverweightContext,
): string[] {
  const measured = resolveSupportCharge(unit);
  if (measured.error !== undefined) return [measured.error];
  const supportContext: IUnitOverweightContext = {
    ...context,
    unitType: context.unitType ?? unit.unitType,
    isSupportVehicle: true,
  };
  const errors = unitOverweightErrors(
    measured.charge,
    unit.tonnage,
    supportContext,
  );
  if (unit.totalWeight === measured.charge) return errors;
  const reported = unitOverweightErrors(
    unit.totalWeight,
    unit.tonnage,
    supportContext,
  );
  return [...new Set([...errors, ...reported])];
}

/**
 * Small support vehicles (< 5 t) measure finished mass and remaining capacity
 * in whole kilograms (`TestSupportVehicle.java:756-765`, `RoundWeight.java:84-88`,
 * `EntityWeightClass.java:76` at MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`);
 * medium/large support (>= 5 t) retain 0.01 t via shared `assessUnitWeight`.
 */
export function withSupportVehicleWeight(
  unit: ISupportVehicle,
): ISupportVehicle {
  const weight = resolveSupportCharge(unit);
  const assessment = assessUnitWeight(
    weight.charge ?? Number.NaN,
    unit.tonnage,
    {
      unitType: unit.unitType,
      isSupportVehicle: true,
    },
  );
  return {
    ...unit,
    totalWeight: assessment.allocated,
    remainingTonnage: assessment.remaining,
  };
}
