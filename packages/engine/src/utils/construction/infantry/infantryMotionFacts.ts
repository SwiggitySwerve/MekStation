/**
 * Motion, specialization bitmask, and mounted-installation sync helpers for
 * conventional infantry (`infantryEffectiveFacts.ts` single owner).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `BLKInfantryFile.java:93-111,234-240`
 * - `ConvInfantry.java:106-125,1980-2105,2890-2893`
 */

import type { InfantrySpecialization } from '@/types/unit/PersonnelInterfaces';
import type { InfantryState } from '@/unit-editor/infantryState';

import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';

import { getEquipmentEntry } from '../equipmentBVResolver';
import { buildFieldGun, resolveMountedFieldGunEntry } from './fieldGuns';
import { getInfantryKitDivisor } from './infantryBVAdapter';
import { parseInfantryMount } from './infantryMounts';
import {
  hasTroopersAntiMekGear,
  isAntiMekGearName,
  isInfantrySourceAmmo,
  type IInfantryMountedInstallation,
  type InfantryEquipmentRow,
} from './infantrySourceMounts';
import {
  blkMotionTypeForEditor,
  infantryMotiveForMotionType,
  mapSourceSpecialization,
  sourceBeastMount,
  SPEC_SCUBA,
  specializationBitFor,
} from './libraryMappingHelpers';
import { squadMotionTypeForMotive } from './platoonComposition';

export const MISSING_INFANTRY_BEAST_REASON =
  'Missing Beast mount declaration for beast-mounted Infantry. Supply a valid Beast:<spec> mount.';
export const AMBIGUOUS_INFANTRY_MECHANIZED_REASON =
  'Ambiguous infantry motion_type "Mechanized": requires a concrete hull mode (Tracked, Wheeled, Hover, or VTOL)';

const CONCRETE_MECHANIZED_MOTIVES: ReadonlySet<InfantryMotive> = new Set([
  InfantryMotive.MECHANIZED_TRACKED,
  InfantryMotive.MECHANIZED_WHEELED,
  InfantryMotive.MECHANIZED_HOVER,
  InfantryMotive.MECHANIZED_VTOL,
]);

export type EffectiveInfantryMotionResolution =
  | {
      readonly ok: true;
      readonly contractMotionType: string;
      readonly motiveType: string;
      readonly beastMount: string | undefined;
      readonly isScubaMotive: boolean;
      readonly motiveChanged: boolean;
    }
  | { readonly ok: false; readonly reason: string };

/** ConvInfantry.java:1994-2007,2093-2096 (48fcb2f64): SUBMARINE and INF_UMU imply SCUBA. */
export function isScubaMotionDeclaration(motionType: string): boolean {
  const trimmed = motionType.trim();
  if (/^beast:/i.test(trimmed)) {
    const parsed = parseInfantryMount(trimmed);
    if (parsed) {
      return (
        parsed.movementMode === 'SUBMARINE' || parsed.movementMode === 'INF_UMU'
      );
    }
    return /^beast:(orca|hipposaur)$/i.test(trimmed);
  }
  return /\b(scuba|umu|inf_umu|submarine)\b/i.test(trimmed);
}

export const normalizeFootToken = (raw: string): string =>
  raw.trim().toLowerCase() === 'foot' ? 'Leg' : raw.trim();

export function hasExplicitInfantryCatalogFacts(
  state: Partial<InfantryState>,
): boolean {
  return (
    state.mountedInstallations !== undefined ||
    state.motiveDeclaration !== undefined ||
    state.specializationMask !== undefined ||
    state.armorKitName !== undefined ||
    state.customArmorDamageDivisor !== undefined ||
    state.customArmorName !== undefined ||
    state.armorFlags !== undefined ||
    state.prostheticEnhancements !== undefined ||
    state.prostheticEnhancementCounts !== undefined ||
    state.disposableWeapon !== undefined ||
    state.srmMunition !== undefined ||
    state.librarySource !== undefined
  );
}

export interface DeclaredInfantryMotion {
  readonly motionType: SquadMotionType;
  readonly infantryMotive: InfantryMotive;
  readonly contractMotionType: string;
  /** Pinned ConvInfantry.java:1980-2016,2890-2893 default [groundMP, jumpMP, umuMP]. */
  readonly defaultMP: readonly [number, number, number];
}

// EntityMovementMode.java:256-305; BLKInfantryFile.java:96-111; ConvInfantry.java:1980-2016,2890-2893.
const MOTIVE_DECLARATION_MAP: Readonly<Record<string, DeclaredInfantryMotion>> =
  Object.fromEntries(
    (
      [
        ['leg|foot|inf_leg', SquadMotionType.FOOT, [1, 0, 0]],
        ['jump|inf_jump', SquadMotionType.JUMP, [1, 3, 0]],
        ['motorized|inf_motorized', SquadMotionType.MOTORIZED, [3, 0, 0]],
        ['tracked', SquadMotionType.TRACKED, [3, 0, 0]],
        ['wheeled', SquadMotionType.WHEELED, [4, 0, 0]],
        ['hover', SquadMotionType.HOVER, [5, 0, 0]],
        ['vtol|microcopter|micro-copter', SquadMotionType.VTOL, [1, 5, 0]],
        ['microlite', SquadMotionType.VTOL, [1, 6, 0]],
        ['scuba|umu|inf_umu', SquadMotionType.UMU, [1, 0, 1]],
        ['motorized scuba', SquadMotionType.UMU, [1, 0, 2]],
        ['submarine', SquadMotionType.UMU, [0, 0, 3], 'SUBMARINE'],
      ] as const
    ).flatMap(([keys, motionType, defaultMP, contractOverride]) => {
      const entry: DeclaredInfantryMotion = {
        motionType,
        infantryMotive: infantryMotiveForMotionType(motionType),
        contractMotionType: contractOverride ?? motionType.toUpperCase(),
        defaultMP,
      };
      return keys.split('|').map((key) => [key, entry] as const);
    }),
  );

/** Single-owner lookup for declared non-beast infantry motion tokens. */
export function lookupDeclaredInfantryMotion(
  rawMotion: string,
): DeclaredInfantryMotion | undefined {
  return MOTIVE_DECLARATION_MAP[rawMotion.trim().toLowerCase()];
}

export function resolveEffectiveInfantryMotion(
  state: Pick<
    InfantryState,
    | 'motionType'
    | 'infantryMotive'
    | 'beastMount'
    | 'umuMP'
    | 'motiveDeclaration'
    | 'librarySource'
  >,
): EffectiveInfantryMotionResolution {
  const source =
    state.librarySource?.unitType === UnitType.INFANTRY
      ? state.librarySource
      : undefined;
  const declared =
    state.motiveDeclaration?.trim() ??
    (source?.motiveType && !source.motiveType.startsWith('Beast:')
      ? source.motiveType.trim()
      : undefined);

  if (state.motionType === SquadMotionType.BEAST) {
    const beast = state.beastMount?.trim();
    if (!beast) {
      return { ok: false, reason: MISSING_INFANTRY_BEAST_REASON };
    }
    const parsedMount = beast.startsWith('Beast:')
      ? parseInfantryMount(beast)
      : undefined;
    if (!parsedMount) {
      return {
        ok: false,
        reason: `Invalid infantry beast mount "${beast}" (BLKInfantryFile.java:98-99, InfantryMount.java:213-261)`,
      };
    }
    const sourceBeast = source
      ? sourceBeastMount(source.beastMount, source.motiveType)
      : undefined;
    return {
      ok: true,
      contractMotionType: 'BEAST',
      motiveType: beast,
      beastMount: beast,
      isScubaMotive: isScubaMotionDeclaration(beast),
      motiveChanged:
        declared !== undefined ||
        (sourceBeast !== undefined && sourceBeast !== beast),
    };
  }

  if (declared) {
    const mapped = lookupDeclaredInfantryMotion(declared);
    if (
      mapped &&
      mapped.motionType === state.motionType &&
      mapped.infantryMotive === state.infantryMotive
    ) {
      const motiveType = normalizeFootToken(declared);
      return {
        ok: true,
        contractMotionType: mapped.contractMotionType,
        motiveType,
        beastMount: undefined,
        isScubaMotive: isScubaMotionDeclaration(motiveType),
        motiveChanged: false,
      };
    }
  }

  if (state.motionType === SquadMotionType.UMU) {
    const motorized =
      state.infantryMotive === InfantryMotive.MOTORIZED ||
      (state.umuMP !== undefined && state.umuMP > 1);
    return {
      ok: true,
      contractMotionType: 'UMU',
      motiveType: motorized ? 'Motorized SCUBA' : 'SCUBA',
      beastMount: undefined,
      isScubaMotive: true,
      motiveChanged: true,
    };
  }

  if (
    state.motionType === SquadMotionType.MECHANIZED &&
    !CONCRETE_MECHANIZED_MOTIVES.has(state.infantryMotive)
  ) {
    return { ok: false, reason: AMBIGUOUS_INFANTRY_MECHANIZED_REASON };
  }

  const effectiveMotive =
    state.motionType === SquadMotionType.FOOT ||
    state.motionType === SquadMotionType.MECHANIZED
      ? state.infantryMotive
      : infantryMotiveForMotionType(state.motionType);
  const motiveType = blkMotionTypeForEditor(effectiveMotive, state.motionType);
  const contractMotionType =
    squadMotionTypeForMotive(effectiveMotive).toUpperCase();

  return {
    ok: true,
    contractMotionType,
    motiveType,
    beastMount: undefined,
    isScubaMotive: isScubaMotionDeclaration(motiveType),
    motiveChanged: declared !== undefined || source !== undefined,
  };
}

export function resolveEffectiveSpecializationMask(
  specialization: InfantrySpecialization,
  baseMask: number,
  effectiveMotionType: string,
  motiveChanged: boolean,
): number {
  const isScubaMotive = isScubaMotionDeclaration(effectiveMotionType);
  if (specialization !== mapSourceSpecialization(baseMask)) {
    return (
      specializationBitFor(specialization) | (isScubaMotive ? SPEC_SCUBA : 0)
    );
  }
  if (motiveChanged) {
    return isScubaMotive ? baseMask | SPEC_SCUBA : baseMask & ~SPEC_SCUBA;
  }
  return baseMask;
}

export function syncMountedInstallationsArmorKit(
  installations: readonly IInfantryMountedInstallation[] | undefined,
  nextKitName: string | undefined,
): IInfantryMountedInstallation[] | undefined {
  if (installations === undefined) return undefined;
  const kept = installations.filter(
    (inst) =>
      !(
        inst.location === 'TROOPERS' &&
        getInfantryKitDivisor(inst.name) !== undefined
      ),
  );
  if (!nextKitName) return kept;
  const entry = getEquipmentEntry(nextKitName);
  return [
    ...kept,
    {
      id: `inf-kit-${entry?.id ?? nextKitName}`,
      equipmentId: entry?.id ?? nextKitName,
      name: nextKitName,
      location: 'TROOPERS',
      sourceRow: null,
    },
  ];
}

export function syncMountedInstallationsAntiMek(
  installations: readonly IInfantryMountedInstallation[] | undefined,
  enabled: boolean,
): IInfantryMountedInstallation[] | undefined {
  if (installations === undefined) return undefined;
  if (enabled) {
    if (hasTroopersAntiMekGear(installations)) return [...installations];
    return [
      ...installations,
      {
        id: 'inf-antimek-gear',
        equipmentId: 'antimekgear',
        name: 'AntiMekGear',
        location: 'TROOPERS',
        sourceRow: null,
      },
    ];
  }
  return installations.filter(
    (inst) =>
      !(
        inst.location === 'TROOPERS' &&
        (isAntiMekGearName(inst.name) || isAntiMekGearName(inst.equipmentId))
      ),
  );
}

export function syncTrooperEquipmentRows(
  rows: readonly InfantryEquipmentRow[],
  options: {
    readonly replaceArmorKit: boolean;
    readonly nextArmorKitName: string | undefined;
    readonly wantAntiMekGear: boolean;
  },
): InfantryEquipmentRow[] {
  const next: InfantryEquipmentRow[] = [];
  let hasAntiMek = false;
  for (const row of rows) {
    if (row.location === 'TROOPERS') {
      const label = row.name ?? row.id;
      if (options.replaceArmorKit && getInfantryKitDivisor(label) !== undefined)
        continue;
      if (isAntiMekGearName(label)) {
        if (!options.wantAntiMekGear) continue;
        hasAntiMek = true;
      }
    }
    next.push(row);
  }
  if (options.replaceArmorKit && options.nextArmorKitName) {
    const entry = getEquipmentEntry(options.nextArmorKitName);
    next.push({
      id: entry?.id ?? options.nextArmorKitName,
      name: options.nextArmorKitName,
      location: 'TROOPERS',
    });
  }
  if (options.wantAntiMekGear && !hasAntiMek) {
    next.push({ id: 'antimekgear', name: 'AntiMekGear', location: 'TROOPERS' });
  }
  return next;
}

export function mapFieldGunAssignmentsFromInstallations(
  installations: readonly IInfantryMountedInstallation[],
): InfantryState['fieldGuns'] {
  return installations
    .filter(
      (inst) =>
        inst.location === 'FIELD_GUNS' &&
        !isInfantrySourceAmmo({ id: inst.equipmentId, name: inst.name }),
    )
    .flatMap((inst) => {
      const gun = resolveMountedFieldGunEntry({
        id: inst.equipmentId,
        name: inst.name,
      });
      return gun
        ? [
            {
              ...buildFieldGun(gun, 0),
              assignmentId: inst.id,
              sourceRow: inst.sourceRow,
            },
          ]
        : [];
    });
}
