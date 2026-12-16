/**
 * Vehicle / VTOL family — template bindings.
 *
 * Pure function mapping an `IVehicleRecordSheetData` to the
 * `{ texts, pips }` structure consumed by `TemplateRecordSheetRenderer`.
 * Text targets are keyed against the Phase-0 `VEHICLE_TEMPLATE_IDS`
 * catalog; pip groups carry a typed `PipCounts` contract computed
 * directly from the unit's armor statistics.
 *
 * No I/O, no DOM, no asset access — a deterministic pure function.
 *
 * @spec openspec/changes/add-templated-vehicle-aero-proto-record-sheets/specs/record-sheet-export/spec.md
 *   (Requirement: Per-Family Record Sheet Adapters)
 */

import type {
  IVehicleRecordSheetData,
  IRecordSheetEquipment,
} from '@/types/printing';
import type { RecordSheetVehicleArmorLocation } from '@/types/printing/RecordSheetVehicleTypes';

import { computeVehicleLocationStructurePoints } from '@/utils/construction/vehicle/structure';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { PipFill, TextBindings } from '../templateRecordSheetRenderer';

import { formatSheetBattleValue } from '../battleValueText';
import {
  formatRecordSheetTonnageText,
  recordSheetMassContext,
} from '../recordSheetMassText';
import { VEHICLE_TEMPLATE_IDS } from '../templateElementIds';
import { vehicleJumpMP } from './movement';

/**
 * Per-location armor pip counts for a vehicle / VTOL.
 *
 * Keys are the canonical template location codes (FR / LS / RS / RR /
 * TU / FT / RO). A value is present only when the unit actually has
 * that location, including installed locations with zero armor.
 */
export interface VehiclePipCounts {
  /** Front armor points. */
  readonly FR?: number;
  /** Left-side armor points. */
  readonly LS?: number;
  /** Right-side armor points. */
  readonly RS?: number;
  /** Rear armor points. */
  readonly RR?: number;
  /** Turret armor points (turret-equipped vehicles). */
  readonly TU?: number;
  /** Front-turret armor points (dual-turret vehicles). */
  readonly FT?: number;
  /** Rotor armor points (VTOLs). */
  readonly RO?: number;
  readonly FRLS?: number;
  readonly FRRS?: number;
  readonly RRLS?: number;
  readonly RRRS?: number;
  readonly RT?: number;
}

/** The result of binding a vehicle to its canonical template. */
export interface VehicleBindings {
  readonly inventory: readonly IRecordSheetEquipment[];
  /** Text injections keyed by template element ID. */
  readonly texts: TextBindings;
  /** Pip-group fills keyed by template pip-group element ID. */
  readonly pips: readonly PipFill[];
  /** Typed per-location pip counts (the fidelity-gate contract). */
  readonly pipCounts: VehiclePipCounts;
}

/**
 * Map an `IVehicleLocationArmor.location` string to the canonical
 * template location code. `Chin` armor renders in the turret block;
 * `Body` has no armor diagram region (internal-only).
 */
const LOCATION_TO_CODE: Record<
  RecordSheetVehicleArmorLocation,
  keyof VehiclePipCounts | null
> = {
  Front: 'FR',
  'Left Side': 'LS',
  'Right Side': 'RS',
  'Front Left': 'FRLS',
  'Front Right': 'FRRS',
  'Rear Left': 'RRLS',
  'Rear Right': 'RRRS',
  Rear: 'RR',
  Turret: 'TU',
  'Turret 2': 'FT',
  Rotor: 'RO',
  Chin: 'TU',
  Body: null,
};

/** Locations without a diagram (Body) have no separate structure track. */
export function vehicleLocationStructure(
  tonnage: number,
  location: RecordSheetVehicleArmorLocation,
): number | undefined {
  return LOCATION_TO_CODE[location] === null
    ? undefined
    : computeVehicleLocationStructurePoints(tonnage);
}

/**
 * Compute the per-location armor pip counts for a vehicle.
 *
 * Each entry's count equals the unit's `current` armor point value for
 * that location — the fidelity gate asserts the rendered pip-element
 * count matches this exactly.
 */
export function computeVehiclePipCounts(
  data: IVehicleRecordSheetData,
): VehiclePipCounts {
  const counts: Partial<Record<keyof VehiclePipCounts, number>> = {};
  for (const loc of data.armorLocations) {
    let code = LOCATION_TO_CODE[loc.location];
    // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, Tank.java:174-177,206-210
    // and SuperHeavyTank.java:79-85,95-98. Both dual layouts use rear RT, front FT.
    if (code === 'TU' && data.turretConfig === 'Dual') code = 'RT';
    if (code && loc.current >= 0) {
      counts[code] = (counts[code] ?? 0) + loc.current;
    }
  }
  return counts;
}

/**
 * Bind a vehicle / VTOL unit to its canonical template.
 *
 * Produces header / movement / crew text injections and the per-arc
 * armor pip fills. Only catalogued template IDs are referenced.
 */
export function bindVehicle(data: IVehicleRecordSheetData): VehicleBindings {
  const { header } = data;
  const pipCounts = computeVehiclePipCounts(data);
  const jump = vehicleJumpMP(data);

  // --- Text bindings (catalogued IDs only) ---
  const texts: Record<string, string> = {
    [VEHICLE_TEMPLATE_IDS.type]: composeUnitName(header.chassis, header.model),
    [VEHICLE_TEMPLATE_IDS.tonnage]: formatRecordSheetTonnageText(
      recordSheetMassContext(data),
    ),
    [VEHICLE_TEMPLATE_IDS.techBase]: header.techBase,
    [VEHICLE_TEMPLATE_IDS.rulesLevel]: header.rulesLevel,
    [VEHICLE_TEMPLATE_IDS.role]: header.role ?? '',
    [VEHICLE_TEMPLATE_IDS.bv]: formatSheetBattleValue(header.battleValue),
    // MML PrintEntity.drawArmor: BAR armor prints "BAR: <rating>" as the type.
    [VEHICLE_TEMPLATE_IDS.armorType]:
      data.barRating !== undefined ? `BAR: ${data.barRating}` : data.armorType,
    [VEHICLE_TEMPLATE_IDS.movementType]: data.motionType,
    [VEHICLE_TEMPLATE_IDS.mpWalk]: String(data.cruiseMP),
    [VEHICLE_TEMPLATE_IDS.mpRun]: String(data.flankMP),
    [VEHICLE_TEMPLATE_IDS.engineType]: header.engineDescription ?? '',
    [VEHICLE_TEMPLATE_IDS.mpJump]: jump === undefined ? '' : String(jump),
    ...(jump === undefined ? { [VEHICLE_TEMPLATE_IDS.lblJump]: '' } : {}),
  };

  // Crew skills — bind the first driver/gunner found.
  const gunner = data.crew.find((c) => c.role === 'gunner') ?? data.crew[0];
  const driver = data.crew.find((c) => c.role === 'driver') ?? data.crew[0];
  texts[VEHICLE_TEMPLATE_IDS.pilotName0] = driver?.name ?? '';
  if (gunner) {
    texts[VEHICLE_TEMPLATE_IDS.gunnerySkill0] = String(gunner.gunnery);
  }
  if (driver) {
    texts[VEHICLE_TEMPLATE_IDS.pilotingSkill0] = String(driver.piloting);
  }

  // MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878, PrintEntity.java:666-714.
  // Every installed facing has structure, including ones with no armor.
  const structure = computeVehicleLocationStructurePoints(header.tonnage);
  const pips: PipFill[] = [];
  for (const code of Object.keys(pipCounts) as (keyof VehiclePipCounts)[]) {
    const count = pipCounts[code];
    if (count === undefined) continue;
    texts[VEHICLE_TEMPLATE_IDS[`textArmor_${code}`]] = String(count);
    if (count > 0) {
      pips.push({
        groupId: VEHICLE_TEMPLATE_IDS[`armorPips${code}`],
        count,
        className: 'pip armor',
      });
    }
    if (structure > 0) {
      pips.push({
        groupId: VEHICLE_TEMPLATE_IDS[`structurePips${code}`],
        count: structure,
        className: 'pip structure',
      });
    }
  }

  return { texts, pips, pipCounts, inventory: data.equipment };
}
