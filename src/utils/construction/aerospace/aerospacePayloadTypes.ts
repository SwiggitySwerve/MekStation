import type { EngineType } from '@/types/construction/EngineType';

import type { EquipmentCatalogEntry } from '../equipmentBV/types';
import type { ParsedAerospaceBlkLine } from './aerospacePayloadTokens';
import type {
  AerospaceChassisFamily as AerospacePayloadFamily,
  AerospaceVerifierFamily,
} from './sourceFamily';

export type {
  AerospaceChassisFamily as AerospacePayloadFamily,
  AerospaceVerifierFamily,
} from './sourceFamily';

/** Optional service-layer registry mass lookup (same seam as `SupportRegistryMass`). */
export type AerospaceRegistryMass = (
  equipmentId: string,
  name?: string,
) => number | undefined;

export interface AerospacePayloadContext {
  /** Override the family derived from `document.unitType`. */
  readonly family?: AerospacePayloadFamily;
  /** Override the ConvFighter engine type derived from `document.engineType`. */
  readonly engineType?: EngineType | null;
  /** Installed engine mass in tons, if an engine-mass-dependent variable item is mounted. */
  readonly engineWeight?: number;
  /** K-F drive mass in tons, required if a JumpShip/WarShip/SpaceStation mounts SRCS/SASRCS. */
  readonly jumpDriveWeight?: number;
  /** Optional service-layer pinned registry mass lookup. */
  readonly registryMassOf?: AerospaceRegistryMass;
}

export type AerospacePayloadDiagnosticCode =
  | 'unsupported-unit-type'
  | 'invalid-tonnage'
  | 'invalid-mount-syntax'
  | 'invalid-mount-size'
  | 'invalid-ammo-shots'
  | 'unresolved-equipment'
  | 'ambiguous-equipment'
  | 'missing-equipment-weight'
  | 'missing-ammo-shots-per-ton'
  | 'unsupported-variable-mass'
  | 'missing-variable-mass-context'
  | 'unresolved-heat-load'
  | 'unresolved-extra-slot-arc';

export interface AerospacePayloadDiagnostic {
  readonly code: AerospacePayloadDiagnosticCode;
  readonly message: string;
  readonly location?: string;
  readonly rawToken?: string;
  readonly equipmentId?: string;
}

export interface AerospacePayloadMount {
  readonly location: string;
  readonly arc: string;
  readonly rawToken: string;
  readonly lookupToken: string;
  readonly equipmentId: string;
  readonly name: string;
  readonly category: string;
  readonly kind: 'weapon' | 'ammo' | 'misc' | 'excluded';
  readonly weight: number;
  readonly isRearMounted: boolean;
  readonly startsBay: boolean;
  readonly isOmniPodMounted: boolean;
  readonly size?: number;
  readonly ammoShots?: number;
  readonly ammoBins?: number;
  readonly usesWeaponSlot: boolean;
  readonly weaponSlots: number;
}

export interface AerospacePayloadWeights {
  /** `TestEntity.getWeightWeapon()` — includes TAG & C3 Master subclasses. */
  readonly weapon: number;
  /** `TestAero` / `TestSmallCraft` / `TestAdvancedAerospace` `getWeightAmmo()`. */
  readonly ammo: number;
  /** `TestAero` / `TestEntity` `getWeightMiscEquip()`. */
  readonly miscEquip: number;
  /** `TestAero.getWeightPowerAmp()` — ConvFighter ICE only (`0` otherwise). */
  readonly powerAmp: number;
  /**
   * Extra firing-arc fire-control mass:
   * - `TestAero`: `0`
   * - `TestSmallCraft`: contributes to `getWeightMisc()` alongside lifeboats/escape pods
   * - `TestAdvancedAerospace`: exact `getWeightFireControl()`
   */
  readonly extraSlotFireControl: number;
}

export interface AerospacePayloadFacts {
  /** ConvFighter `TestEntity.calcHeatNeutralHSRequirement` (incl. +10 stealth armor); `null` outside ConvFighter. */
  readonly heatNeutralRequirement: number | null;
  readonly hasNavalC3: boolean;
  readonly hasStealthArmor: boolean;
  readonly extraSlotByArc: Readonly<Record<string, number>>;
  readonly weaponSlotsByArc: Readonly<Record<string, number>>;
  readonly slotsPerArc: number;
  readonly powerAmpBasisTons: number;
  readonly targetingComputerBasisTons: number;
}

export type AerospacePayloadResult =
  | {
      readonly available: true;
      readonly family: AerospacePayloadFamily;
      readonly verifier: AerospaceVerifierFamily;
      readonly weights: AerospacePayloadWeights;
      readonly facts: AerospacePayloadFacts;
      readonly mounts: readonly AerospacePayloadMount[];
    }
  | {
      readonly available: false;
      readonly family?: AerospacePayloadFamily;
      readonly verifier?: AerospaceVerifierFamily;
      readonly diagnostics: readonly AerospacePayloadDiagnostic[];
    };

export interface InternalAerospaceMount {
  readonly order: number;
  readonly entry: EquipmentCatalogEntry;
  readonly mount: Omit<AerospacePayloadMount, 'weight'> & { weight: number };
  readonly isTargetingComputer: boolean;
  readonly countsTowardTC: boolean;
  readonly energyForPowerAmp: boolean;
  readonly heat: number | null;
  readonly laser: boolean;
  readonly miscHeatExcluded: boolean;
}

export function createInternalAerospaceMount(
  order: number,
  location: string,
  arc: string,
  parsed: Extract<ParsedAerospaceBlkLine, { ok: true }>,
  entry: EquipmentCatalogEntry,
  kind: AerospacePayloadMount['kind'],
  weight: number,
  extra: {
    readonly ammoBins?: number;
    readonly usesWeaponSlot?: boolean;
    readonly weaponSlots?: number;
    readonly isTargetingComputer?: boolean;
    readonly countsTowardTC?: boolean;
    readonly energyForPowerAmp?: boolean;
    readonly heat?: number | null;
    readonly laser?: boolean;
    readonly miscHeatExcluded?: boolean;
  } = {},
): InternalAerospaceMount {
  return {
    order,
    entry,
    mount: {
      location,
      arc,
      rawToken: parsed.rawToken,
      lookupToken: parsed.lookupToken,
      equipmentId: entry.id,
      name: entry.name,
      category: entry.category,
      kind,
      weight,
      isRearMounted: parsed.isRearMounted,
      startsBay: parsed.startsBay,
      isOmniPodMounted: parsed.isOmniPodMounted,
      ...(parsed.size !== undefined ? { size: parsed.size } : {}),
      ...(parsed.ammoShots !== undefined
        ? { ammoShots: parsed.ammoShots }
        : {}),
      ...(extra.ammoBins !== undefined ? { ammoBins: extra.ammoBins } : {}),
      usesWeaponSlot: extra.usesWeaponSlot ?? false,
      weaponSlots: extra.weaponSlots ?? 0,
    },
    isTargetingComputer: extra.isTargetingComputer ?? false,
    countsTowardTC: extra.countsTowardTC ?? false,
    energyForPowerAmp: extra.energyForPowerAmp ?? false,
    heat: extra.heat ?? 0,
    laser: extra.laser ?? false,
    miscHeatExcluded: extra.miscHeatExcluded ?? true,
  };
}
