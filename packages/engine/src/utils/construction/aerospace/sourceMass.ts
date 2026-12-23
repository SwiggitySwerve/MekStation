/**
 * Pure native BLK aerospace/capital construction mass composer.
 *
 * Composes the single-owner leaf calculators (`sourceChassis`, `sourceArmor`,
 * `sourceBays`, `aerospacePayload`) into the exact additive terms, exact total,
 * and final rounded mass for MegaMek `TestAero` (AeroSpaceFighter, ConvFighter),
 * `TestSmallCraft` (SmallCraft, DropShip), and `TestAdvancedAerospace`
 * (JumpShip, WarShip, SpaceStation). Explicitly excludes `FixedWingSupport`
 * (routed to `TestSupportVehicle` / `fixedWingSupportWeight.ts`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `ConstructionReference.java:83-104` (exact additive term names)
 * - `TestAero.java:556-563, 1099-1119` (11 terms, patchwork armor key, heat sinks)
 * - `TestSmallCraft.java:423-432, 837-855` (12 terms, misc = extraSlotCost + lifeBoats)
 * - `TestAdvancedAerospace.java:982-1006` (18 terms, exact summation order)
 * - `TestEntity.java:339-341, 355-357, 993-1003, 2069-2078` (`calculateWeight`)
 * - `BLKAeroSpaceFighterFile.java:310-317`, `BLKDropshipFile.java:237-245`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import { isValidWeight } from '@/utils/physical/weightUtils';

import {
  constructionAllocation,
  roundStandardConstructionMass,
} from '../roundedMass';
import {
  computeAerospacePayload,
  type AerospacePayloadResult,
  type AerospaceRegistryMass,
} from './aerospacePayload';
import { isAerospaceCargoMisc } from './aerospacePayloadTokens';
import {
  computeFixedWingSupportWeight,
  type FixedWingSupportWeightResult,
} from './fixedWingSupportWeight';
import {
  resolveAerospaceSourceArmor,
  type AerospaceSourceArmorResolution,
} from './sourceArmor';
import {
  computeAerospaceTransportMass,
  readLegacyDockingCollars,
  type AerospaceTransportMassResult,
} from './sourceBays';
import {
  computeAerospaceSourceChassis,
  type AerospaceSourceChassis,
} from './sourceChassis';
import {
  getAerospaceVerifierFamily,
  resolveAerospaceChassisFamily,
  isFixedWingSupportSource,
} from './sourceFamily';
import { validateAerospaceChassisInputs } from './sourceMassValidation';

export interface AerospaceSourceMassAvailable {
  readonly available: true;
  /** Exact `ConstructionReference.java` additive term map in verifier summation order. */
  readonly terms: Record<string, number>;
  /** Exact unrounded sum (`calculateWeightExact`) in verifier summation order. */
  readonly exact: number;
  /** Final rounded design mass (`TestEntity.calculateWeight`, kg-round then half-ton ceil). */
  readonly rounded: number;
  /** Local charge from the completed sum, independent of the reference result. */
  readonly charged: number;
}

export interface AerospaceSourceMassUnavailable {
  readonly available: false;
  readonly reason: string;
  readonly unresolved?: readonly string[];
  /** Independent resolved terms preserved when another subsystem could not run. */
  readonly terms?: Record<string, number>;
}

export type AerospaceSourceMassResult =
  | AerospaceSourceMassAvailable
  | AerospaceSourceMassUnavailable;

function setValidTerm(
  terms: Record<string, number>,
  key: string,
  value: number | undefined,
  reasons: string[],
): void {
  if (value === undefined) return;
  if (!isValidWeight(value)) {
    reasons.push(`Invalid non-finite or negative mass term ${key}: ${value}`);
    return;
  }
  terms[key] = value;
}

function assembleTestAeroTerms(
  document: IBlkDocument,
  chassis:
    | Extract<AerospaceSourceChassis, { verifier: 'TestAero' }>
    | undefined,
  armor: AerospaceSourceArmorResolution,
  bays: AerospaceTransportMassResult,
  payload: AerospacePayloadResult,
  hasAsfCargoGap: boolean,
  reasons: string[],
): Record<string, number> {
  // Exact order: TestAero.java:1099-1119 & ConstructionReference.java:99-104.
  const terms: Record<string, number> = {};
  if (chassis) {
    setValidTerm(terms, 'getWeightEngine', chassis.engine, reasons);
    setValidTerm(terms, 'getWeightControls', chassis.controls, reasons);
    setValidTerm(terms, 'getWeightFuel', chassis.fuel, reasons);
    if (chassis.family === 'aerospaceFighter') {
      // TestAero.java:552,561
      setValidTerm(
        terms,
        'getWeightHeatSinks',
        Math.max((document.heatsinks ?? 0) - chassis.freeHeatSinks, 0),
        reasons,
      );
    } else if (
      payload.available &&
      payload.facts.heatNeutralRequirement !== null
    ) {
      // TestAero.java:557-559
      setValidTerm(
        terms,
        'getWeightHeatSinks',
        Math.max(
          payload.facts.heatNeutralRequirement - chassis.freeHeatSinks,
          0,
        ),
        reasons,
      );
    }
  }
  if (armor.supported) {
    setValidTerm(terms, armor.termKey, armor.weight, reasons);
  }
  if (chassis) {
    setValidTerm(terms, 'getWeightMisc', chassis.vstolMisc, reasons);
  }
  if (payload.available) {
    if (!hasAsfCargoGap) {
      setValidTerm(
        terms,
        'getWeightMiscEquip',
        payload.weights.miscEquip,
        reasons,
      );
    }
    setValidTerm(terms, 'getWeightWeapon', payload.weights.weapon, reasons);
    setValidTerm(terms, 'getWeightAmmo', payload.weights.ammo, reasons);
    setValidTerm(terms, 'getWeightPowerAmp', payload.weights.powerAmp, reasons);
  }
  if (bays.available && !hasAsfCargoGap) {
    setValidTerm(terms, 'getWeightCarryingSpace', bays.carryingSpace, reasons);
  }
  return terms;
}

function assembleTestSmallCraftTerms(
  chassis:
    | Extract<AerospaceSourceChassis, { verifier: 'TestSmallCraft' }>
    | undefined,
  armor: AerospaceSourceArmorResolution,
  bays: AerospaceTransportMassResult,
  payload: AerospacePayloadResult,
  reasons: string[],
): Record<string, number> {
  // Exact order: TestSmallCraft.java:837-855 & ConstructionReference.java:90-93.
  const terms: Record<string, number> = {};
  if (chassis) {
    setValidTerm(terms, 'getWeightStructure', chassis.structure, reasons);
    setValidTerm(terms, 'getWeightEngine', chassis.engine, reasons);
    setValidTerm(terms, 'getWeightControls', chassis.controls, reasons);
    setValidTerm(terms, 'getWeightFuel', chassis.fuel, reasons);
    setValidTerm(terms, 'getWeightHeatSinks', chassis.heatSinks, reasons);
  }
  if (armor.supported) {
    setValidTerm(terms, armor.termKey, armor.weight, reasons);
  }
  if (chassis && payload.available) {
    // TestSmallCraft.java:423-432: extraSlotCost + (lifeBoats + escapePods) * 7.
    setValidTerm(
      terms,
      'getWeightMisc',
      payload.weights.extraSlotFireControl + chassis.lifeBoats,
      reasons,
    );
  }
  if (payload.available) {
    setValidTerm(
      terms,
      'getWeightMiscEquip',
      payload.weights.miscEquip,
      reasons,
    );
    setValidTerm(terms, 'getWeightWeapon', payload.weights.weapon, reasons);
    setValidTerm(terms, 'getWeightAmmo', payload.weights.ammo, reasons);
  }
  if (bays.available) {
    setValidTerm(terms, 'getWeightCarryingSpace', bays.carryingSpace, reasons);
    setValidTerm(terms, 'getWeightQuarters', bays.quarters, reasons);
  }
  return terms;
}

function assembleTestAdvancedAerospaceTerms(
  chassis:
    | Extract<AerospaceSourceChassis, { verifier: 'TestAdvancedAerospace' }>
    | undefined,
  armor: AerospaceSourceArmorResolution,
  bays: AerospaceTransportMassResult,
  payload: AerospacePayloadResult,
  reasons: string[],
): Record<string, number> {
  // Exact order: TestAdvancedAerospace.java:982-1006 & ConstructionReference.java:83-87.
  const terms: Record<string, number> = {};
  if (chassis) {
    setValidTerm(terms, 'getWeightStructure', chassis.structure, reasons);
    setValidTerm(terms, 'getWeightEngine', chassis.engine, reasons);
    setValidTerm(terms, 'getWeightKFDrive', chassis.kfDrive, reasons);
    setValidTerm(terms, 'getWeightLFBattery', chassis.lfBattery, reasons);
    setValidTerm(terms, 'getWeightSail', chassis.sail, reasons);
    setValidTerm(terms, 'getWeightControls', chassis.controls, reasons);
    setValidTerm(terms, 'getWeightFuel', chassis.fuel, reasons);
    setValidTerm(terms, 'getWeightHeatSinks', chassis.heatSinks, reasons);
  }
  if (armor.supported) {
    setValidTerm(terms, armor.termKey, armor.weight, reasons);
  }
  if (payload.available) {
    setValidTerm(
      terms,
      'getWeightFireControl',
      payload.weights.extraSlotFireControl,
      reasons,
    );
    setValidTerm(
      terms,
      'getWeightMiscEquip',
      payload.weights.miscEquip,
      reasons,
    );
    setValidTerm(terms, 'getWeightWeapon', payload.weights.weapon, reasons);
    setValidTerm(terms, 'getWeightAmmo', payload.weights.ammo, reasons);
  }
  if (bays.available) {
    setValidTerm(terms, 'getWeightCarryingSpace', bays.carryingSpace, reasons);
    setValidTerm(terms, 'getWeightHardpoints', bays.dockingCollars, reasons);
    setValidTerm(terms, 'getWeightQuarters', bays.quarters, reasons);
  }
  if (chassis) {
    setValidTerm(terms, 'getWeightGravDecks', chassis.gravDecks, reasons);
    setValidTerm(terms, 'getWeightLifeBoats', chassis.lifeBoats, reasons);
  }
  return terms;
}

/**
 * Resolve the verifier from the source. A support aircraft shares a handler
 * category with fighters, but uses TestSupportVehicle (TestEntity.java:147-148
 * and FixedWingSupport.java:131-133 at 48fcb2f64).
 */
export function computeAerospaceConstructionMass(
  document: IBlkDocument,
): AerospaceSourceMassResult | FixedWingSupportWeightResult | undefined {
  if (isFixedWingSupportSource(document.unitType)) {
    return computeFixedWingSupportWeight(document);
  }
  return resolveAerospaceChassisFamily(document.unitType)
    ? computeAerospaceSourceMass(document)
    : undefined;
}

/**
 * Pure native BLK aerospace/capital construction mass calculation for
 * `TestAero`, `TestSmallCraft`, and `TestAdvancedAerospace` (excludes `FixedWingSupport`).
 */
export function computeAerospaceSourceMass(
  document: IBlkDocument,
  registryMassOf?: AerospaceRegistryMass,
): AerospaceSourceMassResult {
  if (!document || typeof document.unitType !== 'string') {
    return {
      available: false,
      reason: 'Missing or invalid BLK document for aerospace source mass',
    };
  }

  if (isFixedWingSupportSource(document.unitType)) {
    return {
      available: false,
      reason:
        'FixedWingSupport uses TestSupportVehicle construction mass (owned by fixedWingSupportWeight.ts)',
    };
  }

  const family = resolveAerospaceChassisFamily(document.unitType);
  if (!family) {
    return {
      available: false,
      reason: `Unsupported unitType for native aerospace source mass: ${document.unitType}`,
    };
  }

  if (!isValidWeight(document.tonnage) || document.tonnage <= 0) {
    return {
      available: false,
      reason: `Invalid aerospace tonnage: ${document.tonnage}`,
    };
  }
  if (
    !document.rawTags ||
    typeof document.rawTags !== 'object' ||
    !Array.isArray(document.armor) ||
    !document.equipmentByLocation ||
    typeof document.equipmentByLocation !== 'object'
  ) {
    return {
      available: false,
      reason:
        'Missing required BLK blocks (rawTags, armor, or equipmentByLocation)',
    };
  }

  const reasons: string[] = [];
  const unresolved: string[] = [];

  const chassisInputError = validateAerospaceChassisInputs(document, family);
  const chassis = chassisInputError
    ? undefined
    : computeAerospaceSourceChassis(document);
  if (chassisInputError) {
    reasons.push(chassisInputError);
  } else if (!chassis) {
    reasons.push(
      `Unsupported or invalid aerospace chassis/engine inputs for ${document.unitType}`,
    );
  }

  const armor = resolveAerospaceSourceArmor(document);
  if (!armor.supported) {
    reasons.push(armor.reason);
  }

  const clan = isClanSourceChassis(document.type);
  const legacyDockingCollars = readLegacyDockingCollars(
    document.unitType,
    document.rawTags,
  );
  // BLKDropshipFile.java:237-245: LongTomIIICannon is injected as Nose weapon/ammo
  // by aerospacePayloadLookup and is ignored by BLKFile.addTransports.
  const rawTransporters = document.transporters ?? [];
  const transporters =
    family === 'dropShip'
      ? rawTransporters.filter((t) => t.trim() !== 'LongTomIIICannon')
      : rawTransporters;

  const bays = computeAerospaceTransportMass({
    transporters,
    clan,
    legacyDockingCollars,
  });
  if (!bays.available) {
    reasons.push(bays.reason);
    unresolved.push(...bays.unresolved);
  }

  const payload = computeAerospacePayload(document, {
    family,
    engineType:
      chassis?.verifier === 'TestAero' ? chassis.engineType : undefined,
    engineWeight: chassis?.engine,
    jumpDriveWeight:
      chassis?.verifier === 'TestAdvancedAerospace'
        ? chassis.kfDrive
        : undefined,
    registryMassOf,
  });
  if (!payload.available) {
    for (const diagnostic of payload.diagnostics) {
      reasons.push(diagnostic.message);
      const token = diagnostic.rawToken ?? diagnostic.equipmentId;
      if (token) unresolved.push(token);
    }
  }

  // BLKAeroSpaceFighterFile.java:310-317 + TestAero.java:1132-1142:
  // F_CARGO equipment on ASF synthesizes a CargoBay in carryingSpace; refuse
  // honestly until aerospacePayload/sourceBays expose that bridge.
  const hasAsfCargoGap =
    family === 'aerospaceFighter' &&
    payload.available &&
    payload.mounts.some((m) => isAerospaceCargoMisc(m.equipmentId));
  if (hasAsfCargoGap) {
    reasons.push(
      'AeroSpaceFighter F_CARGO equipment CargoBay synthesis (BLKAeroSpaceFighterFile.java:310-317) is not yet exposed by aerospacePayload/sourceBays',
    );
  }

  const verifier = getAerospaceVerifierFamily(family);
  const terms =
    verifier === 'TestAero'
      ? assembleTestAeroTerms(
          document,
          chassis?.verifier === 'TestAero' ? chassis : undefined,
          armor,
          bays,
          payload,
          hasAsfCargoGap,
          reasons,
        )
      : verifier === 'TestSmallCraft'
        ? assembleTestSmallCraftTerms(
            chassis?.verifier === 'TestSmallCraft' ? chassis : undefined,
            armor,
            bays,
            payload,
            reasons,
          )
        : assembleTestAdvancedAerospaceTerms(
            chassis?.verifier === 'TestAdvancedAerospace' ? chassis : undefined,
            armor,
            bays,
            payload,
            reasons,
          );

  if (reasons.length > 0) {
    return {
      available: false,
      reason: reasons.join('; '),
      ...(unresolved.length > 0 ? { unresolved } : {}),
      ...(Object.keys(terms).length > 0 ? { terms } : {}),
    };
  }

  // Sum strictly in verifier `calculateWeightExact()` insertion order
  // (TestAero:1099-1119, TestSmallCraft:837-855, TestAdvancedAerospace:982-1006).
  let exact = 0;
  for (const value of Object.values(terms)) {
    exact += value;
  }
  // TestEntity.java:993-1003, 2069-2078: none of TestAero, TestSmallCraft, or
  // TestAdvancedAerospace use kg standard, so final rounding is round(KILO) then ceil(HALF_TON).
  const rounded = roundStandardConstructionMass(exact);
  if (!isValidWeight(exact) || !isValidWeight(rounded)) {
    return {
      available: false,
      reason: `Non-finite aerospace mass sum (exact=${exact}, rounded=${rounded})`,
      terms,
    };
  }

  return {
    available: true,
    terms,
    exact,
    rounded,
    charged: constructionAllocation(exact),
  };
}
