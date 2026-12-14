import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { isValidWeight } from '@/utils/physical/weightUtils';

import type {
  AerospacePayloadContext,
  AerospacePayloadDiagnostic,
  AerospacePayloadResult,
} from './aerospacePayloadTypes';

import { isNativeMegaMekWeaponMount } from '../catalogWeight';
import { isAmmunitionEquipmentId } from '../equipmentBV/catalogLoader';
import { countsTowardTargetingComputer } from '../targetingComputerMass';
import { isPowerAmplifierEnergyWeapon } from '../vehicle/powerAmplifier';
import { getCatalogHeatNeutralWeaponHeat } from '../vehicle/supportPayload';
import { isInsulatorLinkableLaser } from '../vehicle/vehicleHeatLoad';
import {
  collectAerospaceLocationEntries,
  computeConvFighterHeatAndPowerAmp,
  hasKnownChassisTechBase,
  lookupAerospaceEquipmentEntry,
  resolveAerospaceAmmoMount,
  resolveAerospaceNonAmmoMass,
} from './aerospacePayloadLookup';
import {
  canonicalizeAerospaceArc,
  isExcludedAerospaceMiscPlaceholder,
  isStealthArmorMount,
  parseAerospaceBlkMountLine,
  toEquipmentCategory,
} from './aerospacePayloadTokens';
import {
  createInternalAerospaceMount,
  type InternalAerospaceMount,
} from './aerospacePayloadTypes';
import {
  computeAerospaceExtraSlotCost,
  isMassDriverWeapon,
  isTargetingComputerEntry,
  resolveTargetingComputerMass,
  usesAerospaceWeaponSlot,
} from './aerospaceVariableMass';

export type {
  AerospacePayloadContext,
  AerospacePayloadDiagnostic,
  AerospacePayloadDiagnosticCode,
  AerospacePayloadFacts,
  AerospacePayloadFamily,
  AerospacePayloadMount,
  AerospacePayloadResult,
  AerospacePayloadWeights,
  AerospaceRegistryMass,
  AerospaceVerifierFamily,
} from './aerospacePayloadTypes';

import {
  getAerospaceVerifierFamily,
  resolveAerospaceChassisFamily,
} from './sourceFamily';
export { resolveAerospaceChassisFamily as resolveAerospacePayloadFamily } from './sourceFamily';

/**
 * Pure typed aerospace/capital BLK mounted payload lookup and additive mass
 * partition for MegaMek `TestAero`, `TestSmallCraft`, and `TestAdvancedAerospace`.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `TestEntity.java:631-668, 716-770, 945-985`
 * - `TestAero.java:335-363, 483-507, 1132-1140`
 * - `TestSmallCraft.java:153-185, 406-420`
 * - `TestAdvancedAerospace.java:169-206, 459-473`
 */
export function computeAerospacePayload(
  document: IBlkDocument,
  context: AerospacePayloadContext = {},
): AerospacePayloadResult {
  const family =
    context.family ?? resolveAerospaceChassisFamily(document.unitType);
  if (!family) {
    return {
      available: false,
      diagnostics: [
        {
          code: 'unsupported-unit-type',
          message: `UnitType "${document.unitType}" is not supported by aerospace/capital payload rules`,
        },
      ],
    };
  }
  const verifier = getAerospaceVerifierFamily(family);
  if (!isValidWeight(document.tonnage) || document.tonnage <= 0) {
    return {
      available: false,
      family,
      verifier,
      diagnostics: [
        {
          code: 'invalid-tonnage',
          message: `Invalid unit tonnage "${document.tonnage}"`,
        },
      ],
    };
  }

  const diagnostics: AerospacePayloadDiagnostic[] = [];
  const clanChassis = isClanSourceChassis(document.type);
  const chassisTechKnown = hasKnownChassisTechBase(document.type);
  const isSpheroid = document.motionType?.trim().toLowerCase() === 'spheroid';
  const hasInternalBombQuirk =
    document.quirks?.some((q) => q.trim().toLowerCase() === 'internal_bomb') ===
    true;
  let hasStealthArmor = document.armorType === 22;
  let hasNavalC3 = false;

  const internalMounts: InternalAerospaceMount[] = [];
  let order = 0;

  for (const [location, lines] of collectAerospaceLocationEntries(
    document,
    family,
  )) {
    // BLKAeroSpaceFighterFile.java:220,274-279: ASF deduplicates ISCASE per location.
    let addedIsCaseInLocation = false;

    for (const rawLine of lines) {
      const parsed = parseAerospaceBlkMountLine(rawLine);
      if (!parsed) continue;
      if (!parsed.ok) {
        diagnostics.push({
          code: parsed.code,
          message: parsed.message,
          location,
          rawToken: parsed.rawToken,
        });
        continue;
      }

      const arc = canonicalizeAerospaceArc(
        location,
        family,
        isSpheroid,
        parsed.isRearMounted,
      );
      if (!arc) {
        diagnostics.push({
          code: 'unresolved-extra-slot-arc',
          message: `Unknown aerospace location "${location}" for ${family}`,
          location,
          rawToken: parsed.rawToken,
        });
        continue;
      }

      const isAmmo =
        parsed.ammoShots !== undefined ||
        isAmmunitionEquipmentId(parsed.lookupToken);
      if (isAmmo) {
        const ammo = resolveAerospaceAmmoMount(
          parsed.lookupToken,
          parsed.ammoShots,
          verifier,
        );
        if (!ammo.ok) {
          diagnostics.push({
            code: ammo.code,
            message: ammo.message,
            location,
            rawToken: parsed.rawToken,
            ...(ammo.equipmentId ? { equipmentId: ammo.equipmentId } : {}),
          });
          continue;
        }
        internalMounts.push(
          createInternalAerospaceMount(
            order++,
            location,
            arc,
            parsed,
            ammo.entry,
            ammo.kind,
            ammo.weight,
            { ammoBins: ammo.bins },
          ),
        );
        continue;
      }

      const resolved = lookupAerospaceEquipmentEntry(
        parsed.lookupToken,
        clanChassis,
        chassisTechKnown,
        context.registryMassOf,
      );
      if (!resolved.ok) {
        diagnostics.push({
          code: resolved.code,
          message: resolved.message,
          location,
          rawToken: parsed.rawToken,
        });
        continue;
      }

      const entry = resolved.entry;
      if (isStealthArmorMount(entry)) hasStealthArmor = true;
      if (entry.id === 'nc3') hasNavalC3 = true;

      if (isExcludedAerospaceMiscPlaceholder(entry)) {
        internalMounts.push(
          createInternalAerospaceMount(
            order++,
            location,
            arc,
            parsed,
            entry,
            'excluded',
            0,
          ),
        );
        continue;
      }

      const isWeapon = isNativeMegaMekWeaponMount(entry);
      const isTC = !isWeapon && isTargetingComputerEntry(entry);
      const mass = resolveAerospaceNonAmmoMass(entry, {
        isWeapon,
        isTargetingComputer: isTC,
        family,
        tonnage: document.tonnage,
        lookupToken: parsed.lookupToken,
        rawToken: parsed.rawToken,
        size: parsed.size,
        engineWeight: context.engineWeight,
        jumpDriveWeight: context.jumpDriveWeight,
        hasInternalBombQuirk,
        addedIsCaseInLocation,
      });
      if (!mass.ok) {
        diagnostics.push({
          code: mass.code,
          message: mass.message,
          location,
          rawToken: parsed.rawToken,
          equipmentId: entry.id,
        });
        continue;
      }
      if (mass.addedIsCase) addedIsCaseInLocation = true;
      const { kind, weight } = mass;

      const eqCategory = toEquipmentCategory(entry.category, false);
      const usesSlot =
        kind !== 'excluded' && usesAerospaceWeaponSlot(entry, family);
      const weaponSlots = !usesSlot
        ? 0
        : verifier === 'TestAdvancedAerospace' && isMassDriverWeapon(entry.id)
          ? 10
          : 1;

      internalMounts.push(
        createInternalAerospaceMount(
          order++,
          location,
          arc,
          parsed,
          entry,
          kind,
          weight,
          {
            isTargetingComputer: isTC,
            countsTowardTC: countsTowardTargetingComputer(entry.id, eqCategory),
            usesWeaponSlot: usesSlot,
            weaponSlots,
            energyForPowerAmp:
              isWeapon &&
              isPowerAmplifierEnergyWeapon({
                id: entry.id,
                name: entry.name,
                category:
                  entry.category === 'Energy'
                    ? EquipmentCategory.ENERGY_WEAPON
                    : EquipmentCategory.MISC_EQUIPMENT,
                special: entry.special,
              }),
            heat: isWeapon ? getCatalogHeatNeutralWeaponHeat(entry) : 0,
            laser: isWeapon && isInsulatorLinkableLaser(entry),
            miscHeatExcluded: isWeapon || kind === 'excluded',
          },
        ),
      );
    }
  }

  // Second pass: Targeting Computer mass (MiscType.java:614-616,12539-12544).
  const targetingComputerBasisTons = internalMounts.reduce(
    (sum, m) => (m.countsTowardTC ? sum + m.mount.weight : sum),
    0,
  );
  for (const m of internalMounts) {
    if (m.isTargetingComputer) {
      m.mount.weight = resolveTargetingComputerMass(
        m.entry,
        targetingComputerBasisTons,
      );
    }
  }

  let heatNeutralRequirement: number | null = null;
  let powerAmpBasisTons = 0;
  let powerAmp = 0;
  if (family === 'conventionalFighter') {
    const cf = computeConvFighterHeatAndPowerAmp(
      internalMounts.map((m) => ({
        order: m.order,
        location: m.mount.location,
        equipmentId: m.entry.id,
        kind: m.mount.kind,
        weight: m.mount.weight,
        energyForPowerAmp: m.energyForPowerAmp,
        heat: m.heat,
        laser: m.laser,
        miscHeatExcluded: m.miscHeatExcluded,
      })),
      {
        document,
        clanChassis,
        engineTypeOverride: context.engineType,
        hasStealthArmor,
      },
    );
    heatNeutralRequirement = cf.heatNeutralRequirement;
    powerAmpBasisTons = cf.powerAmpBasisTons;
    powerAmp = cf.powerAmp;
    if (cf.diagnostic) diagnostics.push(cf.diagnostic);
  }

  if (diagnostics.length > 0) {
    return { available: false, family, verifier, diagnostics };
  }

  const mounts = internalMounts.map((m) => m.mount);
  let weapon = 0;
  let ammo = 0;
  let miscEquip = 0;
  for (const m of mounts) {
    if (m.kind === 'weapon') weapon += m.weight;
    else if (m.kind === 'ammo') ammo += m.weight;
    else if (m.kind === 'misc') miscEquip += m.weight;
  }

  const extraSlot = computeAerospaceExtraSlotCost(mounts, {
    family,
    hasNavalC3,
  });

  return {
    available: true,
    family,
    verifier,
    weights: {
      weapon,
      ammo,
      miscEquip,
      powerAmp,
      extraSlotFireControl: extraSlot.total,
    },
    facts: {
      heatNeutralRequirement,
      hasNavalC3,
      hasStealthArmor,
      extraSlotByArc: extraSlot.byArc,
      weaponSlotsByArc: extraSlot.weaponSlotsByArc,
      slotsPerArc: extraSlot.slotsPerArc,
      powerAmpBasisTons,
      targetingComputerBasisTons,
    },
    mounts,
  };
}
