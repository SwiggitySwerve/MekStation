/**
 * Pure Conventional Infantry carrying/transport weight adapters.
 *
 * Projects `InfantryState`, catalog/saved `IUnitContract`, and handler
 * `IInfantry` into the authoritative `computeInfantrySourceConstruction` owner —
 * no duplicated weight tables, motive multipliers, beast tables, or fallbacks.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` (`goalPins.megamek`):
 * - `ConvInfantry.java:2153-2155` (`getWeight() -> TestInfantry.getWeight(this)`)
 * - `TestInfantry.java:550-553,565-674` (motive multipliers, beast mounts,
 *   specializations, Anti-Mek gear, field weapons + ammo, `Ceil.HALF_TON`, zero kit mass)
 * - `BLKInfantryFile.java:78-111,229-260`
 */

import { TechBase } from '@/types/enums/TechBase';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantrySpecialization } from '@/types/unit/PersonnelInterfaces';
import { infantryEditorSchema } from '@/types/unit/SmallUnitSerialization';

import type {
  InfantryCarryingWeightStateInput,
  InfantryCarryingWeightContractInput,
  InfantryCarryingWeightUnitInput,
} from './carryingWeightTypes';

import { hasNativeBlkHeader } from '../blkSourceMass';
import {
  AMBIGUOUS_INFANTRY_MECHANIZED_REASON,
  MISSING_INFANTRY_BEAST_REASON,
  resolveEffectiveInfantryMotion,
  resolveEffectiveSpecializationMask,
} from './infantryEffectiveFacts';
import {
  infantryEditedEquipment,
  isAntiMekGearName,
} from './infantrySourceMounts';
import {
  type ILegacyInfantryEdits,
  isLegacyInfantryEditorState,
  upgradeLegacyInfantryLoad,
} from './legacyInfantryUpgrade';
import {
  sourceBeastMount,
  specializationBitFor,
} from './libraryMappingHelpers';
import {
  computeInfantrySourceConstruction,
  type InfantrySourceConstructionResult,
} from './sourceWeight';

export type {
  InfantryCarryingWeightStateInput,
  InfantryCarryingWeightContractInput,
  InfantryCarryingWeightUnitInput,
} from './carryingWeightTypes';

type MotionResolution =
  | { readonly ok: true; readonly motion: string }
  | { readonly ok: false; readonly reason: string };

interface ProjectedInfantryBlkInputs {
  readonly techBase?: string;
  readonly componentTechBases?: { readonly chassis?: string };
  readonly motion: string;
  readonly squadSize?: number;
  readonly squadCount?: number;
  readonly specializationMask?: number;
  readonly hasAntiMek?: boolean;
  readonly troopersEquipment: readonly string[];
  readonly fieldGunsEquipment: readonly string[];
}

const MISSING_BEAST_REASON = MISSING_INFANTRY_BEAST_REASON;
const AMBIGUOUS_MECHANIZED_REASON = AMBIGUOUS_INFANTRY_MECHANIZED_REASON;

const MOTION_TOKEN_TO_BLK: Readonly<Record<string, string>> = {
  FOOT: 'Leg',
  LEG: 'Leg',
  JUMP: 'Jump',
  MOTORIZED: 'Motorized',
  TRACKED: 'Tracked',
  WHEELED: 'Wheeled',
  HOVER: 'Hover',
  VTOL: 'VTOL',
  SUBMARINE: 'Submarine',
  SCUBA: 'SCUBA',
  UMU: 'SCUBA',
};

const unavailable = (reason: string): InfantrySourceConstructionResult => ({
  available: false,
  reason,
});

const isPositiveSafeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;

const normalizeMotionToken = (raw: string): string =>
  raw.trim().toLowerCase() === 'foot' ? 'Leg' : raw.trim();

const rejectAmbiguousMechanized = (token: string): MotionResolution =>
  token.toLowerCase() === 'mechanized'
    ? { ok: false, reason: AMBIGUOUS_MECHANIZED_REASON }
    : { ok: true, motion: normalizeMotionToken(token) };

const equipmentByLocation = (
  equipment: ReadonlyArray<{
    readonly id: string;
    readonly name?: string;
    readonly location?: string;
  }>,
  location: 'TROOPERS' | 'FIELD_GUNS',
): string[] =>
  equipment
    .filter((mount) => mount.location === location)
    .map((mount) => mount.name ?? mount.id);

function blkTypeHeader(
  techBase: string | undefined,
  componentTechBases?: { readonly chassis?: string },
): string {
  const chassis = componentTechBases?.chassis?.trim().toUpperCase();
  if (chassis === 'CLAN') return 'Clan Level 2';
  if (chassis === 'INNER_SPHERE' || chassis === 'IS') return 'IS Level 2';
  const normalized = techBase?.trim().toUpperCase() ?? '';
  return normalized === 'CLAN' || normalized === TechBase.CLAN.toUpperCase()
    ? 'Clan Level 2'
    : 'IS Level 2';
}

function computeProjectedCarryingWeight(
  input: ProjectedInfantryBlkInputs,
): InfantrySourceConstructionResult {
  const type = blkTypeHeader(input.techBase, input.componentTechBases);
  const rawTags: Record<string, string | string[]> = {
    type,
    motion_type: input.motion,
    ...(isPositiveSafeInt(input.squadSize)
      ? { squad_size: String(input.squadSize) }
      : {}),
    ...(isPositiveSafeInt(input.squadCount)
      ? { squadn: String(input.squadCount) }
      : {}),
    ...(input.specializationMask !== undefined && input.specializationMask !== 0
      ? { specialization: String(input.specializationMask) }
      : {}),
    ...(input.hasAntiMek ? { antimek: '4' } : {}),
    ...(input.troopersEquipment.length > 0
      ? { 'Troopers Equipment': [...input.troopersEquipment] }
      : {}),
    ...(input.fieldGunsEquipment.length > 0
      ? { 'Field Guns Equipment': [...input.fieldGunsEquipment] }
      : {}),
  };

  return computeInfantrySourceConstruction({
    unitType: 'Infantry',
    type,
    motionType: input.motion,
    rawTags,
  });
}

/**
 * Compute pinned-MegaMek carrying weight (`TestInfantry.getWeight`) from editor state.
 * Fails closed (`available: false`) on invalid squad counts, missing/invalid beast mount,
 * ambiguous `Mechanized`, or unresolved field equipment.
 */
export function computeInfantryCarryingWeightFromState(
  state: InfantryCarryingWeightStateInput,
): InfantrySourceConstructionResult {
  return measureEditorWeight(state);
}

function measureEditorWeight(
  input: InfantryCarryingWeightStateInput,
  contract?: ILegacyInfantryEdits,
): InfantrySourceConstructionResult {
  let state = input;
  // Old snapshots omit native mounts, specialization bits and Beast identity.
  // Upgrade before deriving any of the load terms, honoring explicit clears.
  if (isLegacyInfantryEditorState(input)) {
    // Only persisted documents carry the complete untrusted editor object.
    // The typed public state slice intentionally omits name, year and armor.
    const editor = contract ? infantryEditorSchema.safeParse(input) : undefined;
    if (editor && !editor.success)
      return unavailable(
        `Invalid legacy infantry editor: ${editor.error.message}`,
      );
    const { load } = upgradeLegacyInfantryLoad(editor?.data ?? input, contract);
    state = {
      ...input,
      ...load,
      componentTechBases:
        input.componentTechBases ?? input.librarySource?.componentTechBases,
    };
  }
  const resolvedMotion = resolveEffectiveInfantryMotion({
    motionType: state.motionType,
    infantryMotive: state.infantryMotive,
    beastMount: state.beastMount,
    umuMP: state.umuMP,
    motiveDeclaration: state.motiveDeclaration,
    librarySource: state.librarySource,
  });
  if (!resolvedMotion.ok) return unavailable(resolvedMotion.reason);

  const equipmentSource =
    state.mountedInstallations !== undefined
      ? { mountedInstallations: state.mountedInstallations }
      : state.librarySource !== undefined
        ? { equipment: state.librarySource.equipment }
        : undefined;
  const equipment = infantryEditedEquipment(equipmentSource, state.fieldGuns);
  const baseSpecMask =
    state.specializationMask ??
    (state.mountedInstallations === undefined
      ? state.librarySource?.specializations
      : undefined) ??
    0;
  const specializationMask = resolveEffectiveSpecializationMask(
    state.specialization,
    baseSpecMask,
    resolvedMotion.motiveType,
    resolvedMotion.motiveChanged,
  );
  const wantAntiMek =
    state.hasAntiMechTraining ||
    state.specialization === InfantrySpecialization.ANTI_MECH;
  const rawTroopers = equipmentByLocation(equipment, 'TROOPERS');
  const troopersEquipment =
    state.mountedInstallations !== undefined && !wantAntiMek
      ? rawTroopers.filter((name) => !isAntiMekGearName(name))
      : rawTroopers;

  const derivedComponentTechBases =
    state.componentTechBases ??
    (state.chassisTechBase !== undefined
      ? {
          chassis:
            state.chassisTechBase === TechBase.CLAN ? 'CLAN' : 'INNER_SPHERE',
        }
      : state.mountedInstallations === undefined
        ? state.librarySource?.componentTechBases
        : undefined);

  return computeProjectedCarryingWeight({
    techBase: state.techBase,
    componentTechBases: derivedComponentTechBases,
    motion: resolvedMotion.motiveType,
    squadSize: state.platoonComposition?.troopersPerSquad ?? state.squadSize,
    squadCount: state.platoonComposition?.squads ?? state.numberOfSquads,
    specializationMask,
    hasAntiMek: wantAntiMek,
    troopersEquipment,
    fieldGunsEquipment: equipmentByLocation(equipment, 'FIELD_GUNS'),
  });
}

function isInfantryEditorStateLike(
  candidate: unknown,
): candidate is InfantryCarryingWeightStateInput {
  if (!candidate || typeof candidate !== 'object') return false;
  const r = candidate as Record<string, unknown>;
  return (
    r.unitType === UnitType.INFANTRY &&
    typeof r.motionType === 'string' &&
    typeof r.infantryMotive === 'string' &&
    typeof r.specialization === 'string' &&
    typeof r.hasAntiMechTraining === 'boolean' &&
    Array.isArray(r.fieldGuns)
  );
}

function resolveContractMotionType(
  contract: InfantryCarryingWeightContractInput,
): MotionResolution {
  const beast = sourceBeastMount(
    contract.beastMount,
    contract.motiveType,
  )?.trim();
  if (beast) return { ok: true, motion: beast };

  const rawMotionUpper = contract.motionType?.trim().toUpperCase();
  if (rawMotionUpper === 'BEAST')
    return { ok: false, reason: MISSING_BEAST_REASON };

  const rawMotive = contract.motiveType?.trim();
  if (rawMotive) return rejectAmbiguousMechanized(rawMotive);

  if (rawMotionUpper) {
    if (rawMotionUpper === 'MECHANIZED')
      return { ok: false, reason: AMBIGUOUS_MECHANIZED_REASON };
    return {
      ok: true,
      motion:
        MOTION_TOKEN_TO_BLK[rawMotionUpper] ?? contract.motionType!.trim(),
    };
  }

  return { ok: false, reason: 'Missing Infantry motion_type tag' };
}

/**
 * Compute pinned-MegaMek carrying weight (`TestInfantry.getWeight`) from a
 * canonical catalog or saved custom `IUnitContract`. Saved contracts with
 * `smallUnitEditor` use the same editor calculation as a live draft.
 */
export function computeInfantryCarryingWeightFromContract(
  contract: InfantryCarryingWeightContractInput,
): InfantrySourceConstructionResult {
  const unitType = contract.unitType?.trim() ?? '';
  if (unitType !== UnitType.INFANTRY) {
    return unavailable(`Expected Infantry BLK document, got "${unitType}"`);
  }

  if (isInfantryEditorStateLike(contract.smallUnitEditor)) {
    return measureEditorWeight(
      {
        ...contract.smallUnitEditor,
        componentTechBases:
          contract.smallUnitEditor.componentTechBases ??
          contract.componentTechBases,
      },
      contract,
    );
  }

  const resolvedMotion = resolveContractMotionType(contract);
  if (!resolvedMotion.ok) return unavailable(resolvedMotion.reason);

  const equipment = contract.equipment ?? [];
  const fieldGunsFromEquipment = equipmentByLocation(equipment, 'FIELD_GUNS');

  return computeProjectedCarryingWeight({
    techBase: contract.techBase,
    componentTechBases: contract.componentTechBases,
    motion: resolvedMotion.motion,
    squadSize: contract.platoon?.squadSize,
    squadCount: contract.platoon?.squadCount,
    specializationMask: contract.specializations,
    hasAntiMek: contract.hasAntiMechTraining === true,
    troopersEquipment: equipmentByLocation(equipment, 'TROOPERS'),
    fieldGunsEquipment:
      fieldGunsFromEquipment.length > 0
        ? fieldGunsFromEquipment
        : (contract.fieldGuns ?? [])
            .map((gun) => gun.name ?? gun.id ?? '')
            .filter(Boolean),
  });
}

function readTagLines(value: string | readonly string[] | undefined): string[] {
  if (value === undefined) return [];
  return (typeof value === 'string' ? value.split(/\r\n?|\n/) : value)
    .map((line) => line.trim())
    .filter(Boolean);
}

function resolveHandlerUnitMotionType(
  unit: InfantryCarryingWeightUnitInput,
): MotionResolution {
  const raw = unit.constructionSource?.motion_type;
  const token = typeof raw === 'string' ? raw.trim() : '';

  if (unit.motionType === SquadMotionType.BEAST) {
    const beast =
      unit.beastMount?.trim() || (token.startsWith('Beast:') ? token : '');
    return beast
      ? { ok: true, motion: beast }
      : { ok: false, reason: MISSING_BEAST_REASON };
  }
  if (token) return rejectAmbiguousMechanized(token);
  if (unit.motionType === SquadMotionType.MECHANIZED) {
    return { ok: false, reason: AMBIGUOUS_MECHANIZED_REASON };
  }
  if (unit.motionType === SquadMotionType.UMU) {
    return {
      ok: true,
      motion: (unit.movement?.umuMP ?? 0) > 1 ? 'Motorized SCUBA' : 'SCUBA',
    };
  }
  const mapped = MOTION_TOKEN_TO_BLK[String(unit.motionType).toUpperCase()];
  return mapped
    ? { ok: true, motion: mapped }
    : {
        ok: false,
        reason: `Unsupported Infantry motion_type: ${String(unit.motionType)}`,
      };
}

/**
 * Compute pinned-MegaMek carrying weight (`TestInfantry.getWeight`) from a
 * handler-layer `IInfantry` unit.
 */
export function computeInfantryCarryingWeightFromUnit(
  unit: InfantryCarryingWeightUnitInput,
): InfantrySourceConstructionResult {
  if (
    unit.nativePersonnelConstruction &&
    hasNativeBlkHeader(unit.nativePersonnelConstruction)
  ) {
    return computeInfantrySourceConstruction(unit.nativePersonnelConstruction);
  }

  const resolvedMotion = resolveHandlerUnitMotionType(unit);
  if (!resolvedMotion.ok) return unavailable(resolvedMotion.reason);

  const sourceFieldGuns = readTagLines(
    unit.constructionSource?.['Field Guns Equipment'],
  );
  return computeProjectedCarryingWeight({
    techBase: unit.techBase,
    motion: resolvedMotion.motion,
    squadSize: unit.squadSize,
    squadCount: unit.numberOfSquads,
    specializationMask:
      unit.bvOffense?.specializations ??
      specializationBitFor(unit.specialization),
    hasAntiMek:
      unit.hasAntiMechTraining ||
      unit.specialization === InfantrySpecialization.ANTI_MECH ||
      unit.bvOffense?.antiMek === true,
    troopersEquipment: readTagLines(
      unit.constructionSource?.['Troopers Equipment'],
    ),
    fieldGunsEquipment:
      sourceFieldGuns.length > 0
        ? sourceFieldGuns
        : unit.fieldGuns
            .map((gun) => gun.name || gun.equipmentId)
            .filter(Boolean),
  });
}
