import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { decodeBlkConstructionEngine } from '@/services/conversion/blkEngineIdentity';
import {
  EngineType,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import { itemAt } from '@/utils/indexed';
import { ceilToHalfTon, isValidWeight } from '@/utils/physical/weightUtils';

import type { EquipmentCatalogEntry } from '../equipmentBV/types';
import type {
  AerospacePayloadDiagnostic,
  AerospaceRegistryMass,
} from './aerospacePayloadTypes';
import type {
  AerospaceChassisFamily as AerospacePayloadFamily,
  AerospaceVerifierFamily,
} from './sourceFamily';

import { loadEquipmentCatalog } from '../equipmentBV/catalogLoader';
import {
  getAmmunitionWeightEntry,
  getEquipmentEntry,
  getLargeAerospaceAmmoEntry,
} from '../equipmentBV/resolution';
import { linkPPCCapacitorWeapons } from '../equipmentBV/weaponLinks';
import {
  resolveRegistryId,
  techRoute,
  techRouteId,
} from '../equipmentBVCatalogData';
import { isClanCaseSourceId } from '../vehicle/equipmentMounts';
import { computePowerAmplifierWeight } from '../vehicle/powerAmplifier';
import { sumVehicleHeatLoad } from '../vehicle/vehicleHeatLoad';
import {
  isAerospaceBombAmmo,
  isAerospaceCargoMisc,
} from './aerospacePayloadTokens';
import { resolveAerospaceVariableMass } from './aerospaceVariableMass';

export function hasKnownChassisTechBase(typeStr: string): boolean {
  return /^(?:is|inner\s*sphere|clan|mixed)\b/i.test(typeStr.trim());
}

/**
 * Pure non-ammunition lookup using existing catalog + registry owners and
 * MegaMek's `"Clan "` / `"IS "` fallback prefix (`BLKAeroSpaceFighterFile.java:286-289`,
 * `BLKDropshipFile.java:308-311`).
 */
export function lookupAerospaceEquipmentEntry(
  lookupToken: string,
  clanChassis: boolean,
  chassisTechKnown: boolean,
  registryMassOf?: AerospaceRegistryMass,
):
  | { readonly ok: true; readonly entry: EquipmentCatalogEntry }
  | {
      readonly ok: false;
      readonly code: 'unresolved-equipment' | 'ambiguous-equipment';
      readonly message: string;
    } {
  const catalog = loadEquipmentCatalog();
  const route = techRoute(lookupToken);
  if (route && !chassisTechKnown && route.INNER_SPHERE !== route.CLAN) {
    const isEntry = catalog.get(route.INNER_SPHERE);
    const clanEntry = catalog.get(route.CLAN);
    if (isEntry?.weight !== clanEntry?.weight) {
      return {
        ok: false,
        code: 'ambiguous-equipment',
        message: `Equipment "${lookupToken}" has distinct IS/Clan owners (${route.INNER_SPHERE} vs ${route.CLAN}) and chassis tech base is unknown`,
      };
    }
  }

  const routedId = techRouteId(lookupToken, clanChassis);
  const routedEntry = routedId ? catalog.get(routedId) : undefined;
  const exactRegistryId = resolveRegistryId(lookupToken);
  const exactRegistryEntry = exactRegistryId
    ? catalog.get(exactRegistryId)
    : undefined;
  const prefix = clanChassis ? 'Clan ' : 'IS ';

  const baseEntry =
    routedEntry ??
    getEquipmentEntry(lookupToken) ??
    getEquipmentEntry(lookupToken.replace(/[ /]+/g, '-')) ??
    getEquipmentEntry(prefix + lookupToken);

  if (!baseEntry) {
    return {
      ok: false,
      code: 'unresolved-equipment',
      message: `Unresolved aerospace equipment token "${lookupToken}"`,
    };
  }

  const injectedMass = registryMassOf?.(lookupToken, baseEntry.name);
  const preferredWeight =
    injectedMass !== undefined
      ? injectedMass
      : exactRegistryEntry?.weight !== undefined &&
          exactRegistryEntry.id !== baseEntry.id
        ? exactRegistryEntry.weight
        : baseEntry.weight;

  return {
    ok: true,
    entry:
      preferredWeight !== baseEntry.weight
        ? { ...baseEntry, weight: preferredWeight }
        : baseEntry,
  };
}

/**
 * Resolve one aerospace/capital ammunition mount under the verifier's exact
 * bin-rounding rule (`TestEntity.java:753-770`, `TestSmallCraft.java:406-420`,
 * `TestAdvancedAerospace.java:459-473`).
 */
export function resolveAerospaceAmmoMount(
  lookupToken: string,
  ammoShots: number | undefined,
  verifier: AerospaceVerifierFamily,
):
  | {
      readonly ok: true;
      readonly entry: EquipmentCatalogEntry;
      readonly kind: 'ammo' | 'excluded';
      readonly weight: number;
      readonly bins: number;
    }
  | {
      readonly ok: false;
      readonly code:
        | 'unresolved-equipment'
        | 'missing-equipment-weight'
        | 'missing-ammo-shots-per-ton';
      readonly message: string;
      readonly equipmentId?: string;
    } {
  const ammoEntry =
    getAmmunitionWeightEntry(lookupToken) ??
    getLargeAerospaceAmmoEntry(lookupToken);
  if (!ammoEntry) {
    return {
      ok: false,
      code: 'unresolved-equipment',
      message: `Unresolved aerospace ammunition token "${lookupToken}"`,
    };
  }
  if (ammoEntry.weight === undefined || !isValidWeight(ammoEntry.weight)) {
    return {
      ok: false,
      code: 'missing-equipment-weight',
      message: `Missing or invalid bin weight for ammunition "${ammoEntry.id}"`,
      equipmentId: ammoEntry.id,
    };
  }
  // MegaMek 48fcb2f64, TestEntity.java:763-765. TestSmallCraft.java:406-420
  // and TestAdvancedAerospace.java:459-473 price all located ammo by bin.
  if (verifier === 'TestAero' && isAerospaceBombAmmo(ammoEntry)) {
    return { ok: true, entry: ammoEntry, kind: 'excluded', weight: 0, bins: 0 };
  }

  let bins = 1;
  if (ammoShots !== undefined && verifier !== 'TestAero') {
    if (ammoShots === 0) {
      bins = 0;
    } else {
      if (!ammoEntry.shotsPerTon || ammoEntry.shotsPerTon <= 0) {
        return {
          ok: false,
          code: 'missing-ammo-shots-per-ton',
          message: `Ammunition "${ammoEntry.id}" is missing shotsPerTon for shot count ${ammoShots}`,
          equipmentId: ammoEntry.id,
        };
      }
      bins = Math.ceil(ammoShots / ammoEntry.shotsPerTon);
    }
  }

  const rawMass = ammoEntry.weight * bins;
  // TestSmallCraft.java:416-417 (unrounded) vs TestAdvancedAerospace.java:470 (per-mount HALF_TON ceil).
  const weight =
    verifier === 'TestAdvancedAerospace' ? ceilToHalfTon(rawMass) : rawMass;
  return { ok: true, entry: ammoEntry, kind: 'ammo', weight, bins };
}

export function collectAerospaceLocationEntries(
  document: IBlkDocument,
  family: AerospacePayloadFamily,
): Array<[string, readonly string[]]> {
  const entries = Object.entries(document.equipmentByLocation).map(
    ([loc, lines]): [string, readonly string[]] => [loc, lines],
  );
  // BLKDropshipFile.java:237-245: legacy LongTomIIICannon transporter injects
  // ISLongTom + ISLongTomAmmo:125 into Nose.
  if (
    family === 'dropShip' &&
    document.transporters?.some((t) => t.trim() === 'LongTomIIICannon')
  ) {
    const injected = ['ISLongTom', 'ISLongTomAmmo:125'];
    const noseIdx = entries.findIndex(
      ([loc]) => loc.trim().toLowerCase() === 'nose',
    );
    if (noseIdx >= 0) {
      const [location, lines] = itemAt(entries, noseIdx);
      entries[noseIdx] = [location, [...injected, ...lines]];
    } else {
      entries.unshift(['Nose', injected]);
    }
  }
  return entries;
}

export interface ConvFighterHeatMountInput {
  readonly order: number;
  readonly location: string;
  readonly equipmentId: string;
  readonly kind: 'weapon' | 'ammo' | 'misc' | 'excluded';
  readonly weight: number;
  readonly energyForPowerAmp: boolean;
  readonly heat: number | null;
  readonly laser: boolean;
  readonly miscHeatExcluded: boolean;
}

/**
 * ConvFighter heat-neutral load & ICE power amplifier
 * (`TestAero.java:483-507,548-563`; `TestEntity.java:945-985`).
 */
export function computeConvFighterHeatAndPowerAmp(
  mounts: readonly ConvFighterHeatMountInput[],
  options: {
    readonly document: IBlkDocument;
    readonly clanChassis: boolean;
    readonly engineTypeOverride?: EngineType | null;
    readonly hasStealthArmor: boolean;
  },
): {
  readonly heatNeutralRequirement: number | null;
  readonly powerAmpBasisTons: number;
  readonly powerAmp: number;
  readonly diagnostic?: AerospacePayloadDiagnostic;
} {
  const { document, clanChassis, engineTypeOverride, hasStealthArmor } =
    options;
  const engineType =
    engineTypeOverride !== undefined
      ? engineTypeOverride
      : decodeBlkConstructionEngine(document.engineType ?? 0, clanChassis);

  const heatMounts = mounts.map((m) => ({
    id: m.equipmentId,
    location: m.location,
    order: m.order,
    laser: m.laser,
    linked: false,
    insulated: false,
    capacitor: false,
    heat: m.heat,
    miscHeatExcluded: m.miscHeatExcluded,
  }));

  const rawHeat = sumVehicleHeatLoad(heatMounts, {
    year: document.year,
    engineType: (engineType ?? undefined) as VehicleEngineType | undefined,
  });

  let diagnostic: AerospacePayloadDiagnostic | undefined;
  let heatNeutralRequirement: number | null = null;
  if (rawHeat === null) {
    diagnostic = {
      code: 'unresolved-heat-load',
      message:
        'Could not compute ConvFighter heat-neutral heat sink requirement',
    };
  } else {
    heatNeutralRequirement = rawHeat + (hasStealthArmor ? 10 : 0);
  }

  let powerAmpBasisTons = 0;
  let powerAmp = 0;
  if (engineType === EngineType.ICE) {
    // TestAero.java:488-501: qualifying energy weapons + linked PPC capacitors.
    const capacitorCandidates = mounts.filter(
      (m) => m.equipmentId === 'ppc-capacitor',
    );
    const weaponLinks = mounts
      .filter((m) => m.kind === 'weapon')
      .map((m) => ({
        id: m.equipmentId,
        location: m.location,
        linked: false,
        capacitorWeight: 0,
      }));
    linkPPCCapacitorWeapons(
      weaponLinks,
      capacitorCandidates.map((c) => ({ location: c.location })),
      document.year,
      (w) => !w.linked,
      (w) => {
        w.linked = true;
        w.capacitorWeight = 1;
      },
    );
    const linkedCapacitorTons = weaponLinks.reduce(
      (sum, w) => sum + w.capacitorWeight,
      0,
    );
    const energyWeaponTons = mounts.reduce(
      (sum, m) => (m.energyForPowerAmp ? sum + m.weight : sum),
      0,
    );
    powerAmpBasisTons = energyWeaponTons + linkedCapacitorTons;
    powerAmp = computePowerAmplifierWeight(powerAmpBasisTons);
  }

  return {
    heatNeutralRequirement,
    powerAmpBasisTons,
    powerAmp,
    ...(diagnostic ? { diagnostic } : {}),
  };
}

/**
 * Determine kind & mass for a single non-ammunition, non-placeholder mount
 * (CASE, IBB cargo exclusion, variable mass, or fixed catalog weight).
 */
export function resolveAerospaceNonAmmoMass(
  entry: EquipmentCatalogEntry,
  options: {
    readonly isWeapon: boolean;
    readonly isTargetingComputer: boolean;
    readonly family: AerospacePayloadFamily;
    readonly tonnage: number;
    readonly lookupToken: string;
    readonly rawToken: string;
    readonly size?: number;
    readonly engineWeight?: number;
    readonly jumpDriveWeight?: number;
    readonly hasInternalBombQuirk: boolean;
    readonly addedIsCaseInLocation: boolean;
  },
):
  | {
      readonly ok: true;
      readonly kind: 'weapon' | 'misc' | 'excluded';
      readonly weight: number;
      readonly addedIsCase: boolean;
    }
  | {
      readonly ok: false;
      readonly code:
        | 'missing-variable-mass-context'
        | 'unsupported-variable-mass'
        | 'missing-equipment-weight';
      readonly message: string;
    } {
  const { isWeapon, isTargetingComputer, family, tonnage, lookupToken } =
    options;
  if (isTargetingComputer) {
    return { ok: true, kind: 'misc', weight: 0, addedIsCase: false };
  }
  if (entry.id === 'case') {
    if (isClanCaseSourceId(lookupToken)) {
      return { ok: true, kind: 'misc', weight: 0, addedIsCase: false };
    }
    if (family === 'aerospaceFighter' && options.addedIsCaseInLocation) {
      return { ok: true, kind: 'excluded', weight: 0, addedIsCase: false };
    }
    return {
      ok: true,
      kind: 'misc',
      weight: entry.weight ?? 0.5,
      addedIsCase: true,
    };
  }
  if (
    !isWeapon &&
    options.hasInternalBombQuirk &&
    isAerospaceCargoMisc(entry.id)
  ) {
    return { ok: true, kind: 'excluded', weight: 0, addedIsCase: false };
  }
  const variable = isWeapon
    ? ({ kind: 'not-variable' } as const)
    : resolveAerospaceVariableMass(entry, {
        family,
        tonnage,
        size: options.size,
        sourceId: options.rawToken,
        engineWeight: options.engineWeight,
        jumpDriveWeight: options.jumpDriveWeight,
      });
  if (variable.kind === 'resolved') {
    return {
      ok: true,
      kind: isWeapon ? 'weapon' : 'misc',
      weight: variable.weight,
      addedIsCase: false,
    };
  }
  if (variable.kind === 'missing-context' || variable.kind === 'unsupported') {
    return {
      ok: false,
      code:
        variable.kind === 'missing-context'
          ? 'missing-variable-mass-context'
          : 'unsupported-variable-mass',
      message: variable.reason,
    };
  }
  if (entry.weight === undefined || !isValidWeight(entry.weight)) {
    return {
      ok: false,
      code: 'missing-equipment-weight',
      message: `Missing or invalid weight for "${entry.id}"`,
    };
  }
  return {
    ok: true,
    kind: isWeapon ? 'weapon' : 'misc',
    weight: entry.weight,
    addedIsCase: false,
  };
}
