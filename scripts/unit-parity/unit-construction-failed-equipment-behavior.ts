/**
 * Real production validator behavioral probes for `showFailedEquip` across all
 * 11 `(family, verifierClass)` cells (10 active consumer cells / 14 concrete
 * subtypes + `infantry/TestInfantry` inapplicable).
 *
 * Reuses `CELL_DESIGN_SPECS`, `defaultCheckCatalog`, `evaluateProductionDesign`,
 * `MTFParserService`, `FailedEquipmentValidation`, the shared probe core
 * (`scripts/unit-parity/unit-construction-behavior-core.ts`), and the single failed-equipment
 * policy owner (`packages/engine/src/utils/validation/failedEquipment.ts`). Never manufactures
 * settings, duplicates validators, or reads committed unit fixtures/catalogs.
 *
 * Pinned reference commits (`config/reference-policy/derivation.json` `goalPins`):
 * - megamek:    `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - megameklab: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 * - mm-data:    `50f7efef0c9f775b0258f8283525ed4f906e1985`
 * - mekhq:      `e7adc2c6f3b17ec8ad243d30843e22207fe935e4`
 */
import type {
  ISettingContext,
  LocalSetting,
} from './unit-construction-settings';

import { MTFParserService } from '../../packages/engine/src/services/conversion/MTFParserService';
import { FailedEquipmentValidation } from '../../packages/engine/src/services/validation/rules/universal/FailedEquipmentValidation';
import {
  FAILED_EQUIPMENT_IGNORE_BY_PROFILE,
  deriveBlkFailedEquipmentProfile,
  failedEquipmentErrors,
  type FailedEquipmentProfile,
} from '../../packages/engine/src/utils/validation/failedEquipment';
import {
  BEHAVIOR_CELL_IDS,
  BEHAVIOR_GOAL_PINS,
  defaultCheckCatalog,
  evaluateProductionDesign,
  type BehaviorCellId,
  type BehaviorProbeStatus,
  type IEvaluationRequest,
  type IRulePin,
  type IValidationOutcome,
} from './unit-construction-behavior';
import {
  aggregateCellObservations,
  appendToBlkBlock,
  checkCatalogForCell,
  checkValidControlOutcome,
  classifyOutcomeIntegrity,
  emptyCellResult,
  evaluateBlkDesign,
  probeCellsById,
  toBehaviorLocalSetting,
  withVariantPayload,
  type CatalogCheckFn,
  type ICellProbeResult,
} from './unit-construction-behavior-core';
import {
  CELL_DESIGN_SPECS,
  type IBlkDesignSpec,
  type IMechDesignSpec,
  type SubtypeDesignSpec,
} from './unit-construction-behavior-designs';

export const UNKNOWN_FAILED_EQUIPMENT_TOKEN = 'ISUnknownProbeEquipment9999';

const MM = BEHAVIOR_GOAL_PINS.megamek;

/**
 * Every `showFailedEquip` rule `file:line` citation verified against local
 * `goalPins.megamek` (`48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 */
export const FAILED_EQUIPMENT_RULE_PINS: Readonly<Record<string, IRulePin>> = {
  TestMek: {
    megamekCommit: MM,
    site: 'TestMek.java:763 -> TestEntity.java:276-283,1624-1638',
    xmlSite:
      'TestXMLOption.java:66-68,79-80,168-175,193-195; UnitVerifierOptions.xml:43-45,61-63',
  },
  TestProtoMek: {
    megamekCommit: MM,
    site: 'TestProtoMek.java:265 -> TestEntity.java:276-283,1624-1638 (native BLKProtoMekFile.java:216-247 omits addFailedEquipment & drops unknown located items)',
    xmlSite:
      'TestXMLOption.java:66-68,79-80,168-175,193-195; UnitVerifierOptions.xml:93-94,110-112',
  },
  TestTank: {
    megamekCommit: MM,
    site: 'TestTank.java:420 -> TestEntity.java:276-283,1624-1638',
    xmlSite:
      'TestXMLOption.java:66-68,79-80,168-175,193-195; UnitVerifierOptions.xml:144-145',
  },
  TestSupportVehicle: {
    megamekCommit: MM,
    site: 'TestSupportVehicle.java:1213 -> TestEntity.java:276-283,1624-1638',
    xmlSite:
      'TestXMLOption.java:66-68,79-80,168-175,193-195; UnitVerifierOptions.xml:144-145',
  },
  TestAero: {
    megamekCommit: MM,
    site: 'TestAero.java:825 -> TestEntity.java:276-283,1624-1638',
    xmlSite:
      'TestXMLOption.java:66-68,79-80,168-175,193-195; EntityVerifier.java:89',
  },
  TestSmallCraft: {
    megamekCommit: MM,
    site: 'TestSmallCraft.java:575 -> TestEntity.java:276-283,1624-1638',
    xmlSite:
      'TestXMLOption.java:66-68,79-80,168-175,193-195; EntityVerifier.java:89',
  },
  TestAdvancedAerospace: {
    megamekCommit: MM,
    site: 'TestAdvancedAerospace.java:676 -> TestEntity.java:276-283,1624-1638',
    xmlSite:
      'TestXMLOption.java:66-68,79-80,168-175,193-195; EntityVerifier.java:89',
  },
  TestBattleArmor: {
    megamekCommit: MM,
    site: 'TestBattleArmor.java:1084 -> TestEntity.java:276-283,1624-1638',
    xmlSite:
      'TestXMLOption.java:66-68,79-80,168-175,193-195; EntityVerifier.java:92',
  },
};

export type FailedEquipmentProbeCase =
  | 'baseline'
  | 'valid-control'
  | 'unknown'
  | 'mek-ignore'
  | 'mek-near-miss'
  | 'protomek-loader-unknown'
  | 'protomek-supplied-failed';

export interface IFailedEquipmentEvaluationRequest {
  readonly probeCase: FailedEquipmentProbeCase;
  readonly token: string | null;
  readonly request: IEvaluationRequest;
  readonly suppliedFailedEquipment?: readonly string[];
}

export interface IFailedEquipmentProbeOptions {
  readonly checkCatalog?: CatalogCheckFn;
  readonly evaluate?: (
    req: IFailedEquipmentEvaluationRequest,
  ) => IValidationOutcome;
}

export interface ITokenOutcome {
  readonly token: string;
  readonly outcome: IValidationOutcome;
}

export interface ISubtypeFailedEquipmentObservation {
  readonly subtype: string;
  readonly expectedHandler: string;
  readonly owner: string;
  readonly status: Exclude<BehaviorProbeStatus, 'inapplicable'>;
  readonly observed: boolean | null;
  readonly mountSite: string;
  readonly validControlItem: string;
  readonly unknownToken: string;
  readonly expectedFailedError: string;
  readonly baseline: IValidationOutcome;
  readonly validControl: IValidationOutcome;
  readonly unknown: IValidationOutcome;
  readonly mekIgnores?: readonly ITokenOutcome[];
  readonly mekNearMisses?: readonly ITokenOutcome[];
  readonly protoMekLoaderNegativeControl?: IValidationOutcome;
  readonly reason: string | null;
}

export type IFailedEquipmentCellResult = ICellProbeResult<
  'showFailedEquip',
  BehaviorProbeStatus,
  ISubtypeFailedEquipmentObservation
>;

interface IBlkMountProbeConfig {
  readonly blockTag: string;
  readonly validItem: string;
  readonly unknownLine?: string;
  readonly isProtoMekLoaderBoundary?: boolean;
}

const NOSE_SMALL_LASER: IBlkMountProbeConfig = {
  blockTag: 'Nose Equipment',
  validItem: 'ISSmallLaser',
};

const BLK_MOUNT_PROBE_CONFIG: Readonly<Record<string, IBlkMountProbeConfig>> = {
  ProtoMek: {
    blockTag: 'Torso Equipment',
    validItem: 'CLERSmallLaser',
    isProtoMekLoaderBoundary: true,
  },
  Tank: { blockTag: 'Front Equipment', validItem: 'ISSmallLaser' },
  VTOL: { blockTag: 'Front Equipment', validItem: 'ISSmallLaser' },
  SupportTank: { blockTag: 'Front Equipment', validItem: 'ISMachineGun' },
  AeroSpaceFighter: NOSE_SMALL_LASER,
  ConvFighter: { blockTag: 'Nose Equipment', validItem: 'ISMachineGun' },
  FixedWingSupport: { blockTag: 'Nose Equipment', validItem: 'ISMachineGun' },
  SmallCraft: NOSE_SMALL_LASER,
  DropShip: NOSE_SMALL_LASER,
  WarShip: NOSE_SMALL_LASER,
  JumpShip: NOSE_SMALL_LASER,
  SpaceStation: NOSE_SMALL_LASER,
  BattleArmor: {
    blockTag: 'Squad Equipment',
    validItem: 'ISBAHeavyRecoillessRifle:RA',
    unknownLine: `${UNKNOWN_FAILED_EQUIPMENT_TOKEN}:RA`,
  },
};

const MECH_MTF_VALID_ITEM = 'ISSmallLaser';

function isBehaviorCellId(id: string): id is BehaviorCellId {
  return Object.hasOwn(CELL_DESIGN_SPECS, id);
}

function mtfLocation(header: string, occupied: readonly string[]): string[] {
  return [
    header,
    ...occupied,
    ...Array.from({ length: 12 - occupied.length }, () => '-Empty-'),
    '',
  ];
}

function buildMechMtfFromSpec(
  spec: IMechDesignSpec,
  leftTorsoSlot0Token: string,
): string {
  const base = spec.underweight;
  const armor = base.armor?.allocation as {
    readonly HD: number;
    readonly CT: { readonly front: number; readonly rear: number };
    readonly LT: { readonly front: number; readonly rear: number };
    readonly RT: { readonly front: number; readonly rear: number };
    readonly LA: number;
    readonly RA: number;
    readonly LL: number;
    readonly RL: number;
  };
  return [
    'Version:1.0',
    `chassis:${base.chassis ?? 'BehaviorProbe'}`,
    `model:${base.model ?? 'BP-1'}`,
    '',
    `Config:${base.configuration ?? 'Biped'}`,
    `TechBase:${base.techBase ?? 'Inner Sphere'}`,
    `Era:${base.year ?? 3050}`,
    'Source:TRO 3050',
    'Rules Level:2',
    '',
    `Mass:${base.tonnage ?? spec.designTons}`,
    `Engine:${base.engine?.rating ?? 250} Fusion Engine`,
    'Structure:IS Standard',
    'Myomer:Standard',
    '',
    `Heat Sinks:${base.heatSinks?.count ?? 10} Single`,
    `Walk MP:${base.movement?.walk ?? 5}`,
    `Jump MP:${base.movement?.jump ?? 0}`,
    '',
    'Armor:Standard(Inner Sphere)',
    `LA Armor:${armor.LA}`,
    `RA Armor:${armor.RA}`,
    `LT Armor:${armor.LT.front}`,
    `RT Armor:${armor.RT.front}`,
    `CT Armor:${armor.CT.front}`,
    `HD Armor:${armor.HD}`,
    `LL Armor:${armor.LL}`,
    `RL Armor:${armor.RL}`,
    `RTL Armor:${armor.LT.rear}`,
    `RTR Armor:${armor.RT.rear}`,
    `RTC Armor:${armor.CT.rear}`,
    '',
    'Weapons:4',
    '1 ISLargeLaser, Right Torso',
    '1 ISLargeLaser, Right Arm',
    '1 ISMediumLaser, Left Arm',
    '1 ISSmallLaser, Left Arm',
    '',
    ...mtfLocation('Left Arm:', [
      'Shoulder',
      'Upper Arm Actuator',
      'Lower Arm Actuator',
      'Hand Actuator',
      'ISMediumLaser',
      'ISSmallLaser',
    ]),
    ...mtfLocation('Right Arm:', [
      'Shoulder',
      'Upper Arm Actuator',
      'Lower Arm Actuator',
      'Hand Actuator',
      'ISLargeLaser',
      'ISLargeLaser',
    ]),
    ...mtfLocation('Left Torso:', [leftTorsoSlot0Token]),
    ...mtfLocation('Right Torso:', ['ISLargeLaser', 'ISLargeLaser']),
    ...mtfLocation('Center Torso:', [
      'Fusion Engine',
      'Fusion Engine',
      'Fusion Engine',
      'Gyro',
      'Gyro',
      'Gyro',
      'Gyro',
      'Fusion Engine',
      'Fusion Engine',
      'Fusion Engine',
    ]),
    ...mtfLocation('Head:', [
      'Life Support',
      'Sensors',
      'Cockpit',
      '-Empty-',
      'Sensors',
      'Life Support',
    ]),
    ...mtfLocation('Left Leg:', [
      'Hip',
      'Upper Leg Actuator',
      'Lower Leg Actuator',
      'Foot Actuator',
    ]),
    ...mtfLocation('Right Leg:', [
      'Hip',
      'Upper Leg Actuator',
      'Lower Leg Actuator',
      'Foot Actuator',
    ]),
  ].join('\n');
}

function makeMechEvaluationRequest(
  family: string,
  verifierClass: string,
  spec: IMechDesignSpec,
  slotToken: string,
):
  | { readonly ok: true; readonly request: IEvaluationRequest }
  | { readonly ok: false; readonly outcome: IValidationOutcome } {
  const mtfText = buildMechMtfFromSpec(spec, slotToken);
  const parsed = new MTFParserService().parse(mtfText);
  if (!parsed.success || !parsed.unit) {
    return {
      ok: false,
      outcome: {
        stage: 'parse-error',
        isValid: false,
        errors: parsed.errors,
        warnings: parsed.warnings,
        handlerName: null,
        failure: `MTF parse failed: ${parsed.errors.join('; ')}`,
      },
    };
  }
  return {
    ok: true,
    request: {
      family,
      verifierClass,
      subtype: spec.subtype,
      variant: 'baseline',
      spec: withVariantPayload(spec, 'baseline', { ...parsed.unit }),
    },
  };
}

function makeBlkEvaluationRequest(
  family: string,
  verifierClass: string,
  spec: IBlkDesignSpec,
  blkText: string,
): IEvaluationRequest {
  return {
    family,
    verifierClass,
    subtype: spec.subtype,
    variant: 'baseline',
    spec: withVariantPayload(spec, 'baseline', blkText),
  };
}

export function defaultEvaluateFailedEquipment(
  evalReq: IFailedEquipmentEvaluationRequest,
): IValidationOutcome {
  if (evalReq.suppliedFailedEquipment) {
    if (evalReq.request.spec.kind !== 'blk') {
      return {
        stage: 'exception',
        isValid: false,
        errors: [],
        warnings: [],
        handlerName: null,
        failure: 'suppliedFailedEquipment evaluation requires a BLK spec',
      };
    }
    return evaluateBlkDesign(
      evalReq.request.spec,
      evalReq.request.variant,
      evalReq.suppliedFailedEquipment,
    );
  }
  return evaluateProductionDesign(evalReq.request);
}

const FAILED_EQUIPMENT_ERROR_PREFIX = 'Equipment that Failed to Load:';

function expectedProtoUnavailableMassErrorFor(token: string): string {
  return `Construction weight unavailable: ${token}`;
}

function isTokenSpecificUnavailableMassError(
  error: string,
  token: string,
): boolean {
  return (
    error.startsWith('Construction weight unavailable:') &&
    error.includes(token)
  );
}

function classifySpecificUnknownRejection(
  outcome: IValidationOutcome,
  expectedFailedError: string,
  token: string,
  label: string,
  allowTokenUnavailableMass = true,
): {
  readonly status: Exclude<BehaviorProbeStatus, 'inapplicable' | 'observed'>;
  readonly reason: string;
} | null {
  const integrity = classifyOutcomeIntegrity(outcome, label);
  if (integrity) return integrity;

  if (outcome.isValid) {
    return {
      status: 'unexpected-skip',
      reason: `unexpected-skip: ${label} with unknown token "${token}" returned isValid=true`,
    };
  }

  if (!outcome.errors.includes(expectedFailedError)) {
    return {
      status: 'refusal',
      reason: `${label}: rejected without expected failed-equipment error "${expectedFailedError}" (unrelated rejection: ${outcome.errors.join('; ')})`,
    };
  }

  const unrelatedErrors = outcome.errors.filter(
    (err) =>
      err !== expectedFailedError &&
      (!allowTokenUnavailableMass ||
        !isTokenSpecificUnavailableMassError(err, token)),
  );
  if (unrelatedErrors.length > 0) {
    return {
      status: 'drift',
      reason: `${label}: unrelated error(s) accompanied failed-equipment rejection (${unrelatedErrors.join('; ')})`,
    };
  }

  return null;
}

function classifyProtoMekLoaderNegativeControl(
  outcome: IValidationOutcome,
  expectedFailedError: string,
  token: string,
  label: string,
): {
  readonly status: Exclude<BehaviorProbeStatus, 'inapplicable' | 'observed'>;
  readonly reason: string;
} | null {
  const loaderCheck = classifyOutcomeIntegrity(outcome, label);
  if (loaderCheck) return loaderCheck;

  if (outcome.parsedFailedEquipment === undefined) {
    return {
      status: 'drift',
      reason: `${label}: missing captured parsedFailedEquipment state`,
    };
  }

  if (outcome.parsedFailedEquipment.length > 0) {
    return {
      status: 'drift',
      reason: `${label}: native ProtoMek BLK load populated parsedFailedEquipment (${outcome.parsedFailedEquipment.join('; ')}) contrary to BLKProtoMekFile.java:216-247`,
    };
  }

  const failedEquipErrors = outcome.errors.filter(
    (err) =>
      err === expectedFailedError ||
      err.includes(FAILED_EQUIPMENT_ERROR_PREFIX),
  );
  if (failedEquipErrors.length > 0) {
    return {
      status: 'drift',
      reason: `${label}: native ProtoMek BLK load emitted failed-equipment error (${failedEquipErrors.join('; ')}) contrary to BLKProtoMekFile.java:216-247`,
    };
  }

  const expectedUnavailableMassError =
    expectedProtoUnavailableMassErrorFor(token);
  if (outcome.isValid) {
    return {
      status: 'drift',
      reason: `${label}: returned isValid=true without required retained-mount unavailable-mass refusal "${expectedUnavailableMassError}"`,
    };
  }

  if (!outcome.errors.includes(expectedUnavailableMassError)) {
    return {
      status: 'drift',
      reason: `${label}: missing required token-specific unavailable-mass refusal "${expectedUnavailableMassError}" (got: ${outcome.errors.join('; ')})`,
    };
  }

  const unrelatedErrors = outcome.errors.filter(
    (err) => err !== expectedUnavailableMassError,
  );
  if (unrelatedErrors.length > 0) {
    return {
      status: 'drift',
      reason: `${label}: unrelated error(s) accompanied retained-mount unavailable-mass refusal (${unrelatedErrors.join('; ')})`,
    };
  }

  if (outcome.errors.length !== 1) {
    return {
      status: 'drift',
      reason: `${label}: expected exact single unavailable-mass refusal "${expectedUnavailableMassError}", got ${outcome.errors.length} error(s)`,
    };
  }

  return null;
}

function expectedFailedErrorFor(
  kind: 'mech' | 'blk',
  profile: FailedEquipmentProfile,
  token: string,
): string {
  const message =
    failedEquipmentErrors([token], { profile })[0] ??
    `Equipment that Failed to Load: ${token}`;
  return kind === 'mech'
    ? `${FailedEquipmentValidation.id}: ${message}`
    : message;
}

function ownerForSubtype(spec: SubtypeDesignSpec): string {
  if (spec.kind === 'mech') {
    return 'packages/engine/src/services/conversion/MTFParserService.ts parse -> packages/engine/src/services/units/unitLoaderService/mtfFailedEquipment.ts -> packages/engine/src/services/validation/rules/universal/FailedEquipmentValidation.ts (VAL-UNIV-016) via packages/engine/src/utils/validation/failedEquipment.ts';
  }
  if (spec.subtype === 'ProtoMek') {
    return 'packages/engine/src/services/units/handlers/ProtoMechUnitHandler.ts parse/validate -> packages/engine/src/services/units/handlers/AbstractUnitTypeHandler.ts validateCommonRules -> packages/engine/src/services/units/handlers/blkFailedEquipment.ts via packages/engine/src/utils/validation/failedEquipment.ts (native BLKProtoMekFile.java:216-247 omits addFailedEquipment & drops unknown located mounts; local ProtoMechUnitHandler retains raw mount with empty failedEquipment and refuses unavailable mass via packages/engine/src/utils/construction/protomech/validation.ts; TestProtoMek.java:265 verifier)';
  }
  return `packages/engine/src/services/units/handlers/${spec.expectedHandler}.ts parse/validate -> packages/engine/src/services/units/handlers/AbstractUnitTypeHandler.ts -> packages/engine/src/services/units/handlers/blkFailedEquipment.ts via packages/engine/src/utils/validation/failedEquipment.ts`;
}

function buildNearMissTokens(
  ignoredTokens: readonly string[],
): readonly string[] {
  const nearMisses: string[] = ignoredTokens.map((token) => {
    const lowered = token.toLowerCase();
    return lowered !== token ? lowered : `${token}X`;
  });
  const first = ignoredTokens[0];
  if (first) {
    nearMisses.push(`${first} II`);
  }
  return nearMisses;
}

function probeMechSubtype(
  family: string,
  verifierClass: string,
  spec: IMechDesignSpec,
  evaluate: (req: IFailedEquipmentEvaluationRequest) => IValidationOutcome,
): ISubtypeFailedEquipmentObservation {
  const owner = ownerForSubtype(spec);
  const expectedFailedError = expectedFailedErrorFor(
    'mech',
    'mek',
    UNKNOWN_FAILED_EQUIPMENT_TOKEN,
  );
  const runSlot = (
    probeCase: FailedEquipmentProbeCase,
    slotToken: string,
    reportedToken: string | null,
  ): IValidationOutcome => {
    const built = makeMechEvaluationRequest(
      family,
      verifierClass,
      spec,
      slotToken,
    );
    if (!built.ok) return built.outcome;
    return evaluate({
      probeCase,
      token: reportedToken,
      request: built.request,
    });
  };

  const baseline = runSlot('baseline', '-Empty-', null);
  const validControl = runSlot(
    'valid-control',
    MECH_MTF_VALID_ITEM,
    MECH_MTF_VALID_ITEM,
  );
  const unknown = runSlot(
    'unknown',
    UNKNOWN_FAILED_EQUIPMENT_TOKEN,
    UNKNOWN_FAILED_EQUIPMENT_TOKEN,
  );

  const mekIgnores: ITokenOutcome[] =
    FAILED_EQUIPMENT_IGNORE_BY_PROFILE.mek.map((token) => ({
      token,
      outcome: runSlot('mek-ignore', token, token),
    }));
  const mekNearMisses: ITokenOutcome[] = buildNearMissTokens(
    FAILED_EQUIPMENT_IGNORE_BY_PROFILE.mek,
  ).map((nearMiss) => ({
    token: nearMiss,
    outcome: runSlot('mek-near-miss', nearMiss, nearMiss),
  }));

  const baseFields = {
    subtype: spec.subtype,
    expectedHandler: spec.expectedHandler,
    owner,
    mountSite: 'MTF Left Torso: slot 0',
    validControlItem: MECH_MTF_VALID_ITEM,
    unknownToken: UNKNOWN_FAILED_EQUIPMENT_TOKEN,
    expectedFailedError,
    baseline,
    validControl,
    unknown,
    mekIgnores,
    mekNearMisses,
  };
  const fail = (
    status: Exclude<BehaviorProbeStatus, 'inapplicable' | 'observed'>,
    reason: string,
  ): ISubtypeFailedEquipmentObservation => ({
    ...baseFields,
    status,
    observed: null,
    reason,
  });

  const baseIssue = checkValidControlOutcome(
    baseline,
    `${spec.subtype} baseline`,
    (errors) => `clean MTF baseline rejected (${errors.join('; ')})`,
  );
  if (baseIssue) return fail(baseIssue.status, baseIssue.reason);

  const controlIssue = checkValidControlOutcome(
    validControl,
    `${spec.subtype} valid-control`,
    (errors) =>
      `valid control "${MECH_MTF_VALID_ITEM}" rejected (${errors.join('; ')})`,
  );
  if (controlIssue) return fail(controlIssue.status, controlIssue.reason);

  const unknownIssue = classifySpecificUnknownRejection(
    unknown,
    expectedFailedError,
    UNKNOWN_FAILED_EQUIPMENT_TOKEN,
    `${spec.subtype} unknown`,
  );
  if (unknownIssue) return fail(unknownIssue.status, unknownIssue.reason);

  for (const ignored of mekIgnores) {
    const check = classifyOutcomeIntegrity(
      ignored.outcome,
      `${spec.subtype} mek-ignore(${ignored.token})`,
    );
    if (check) return fail(check.status, check.reason);
    if (!ignored.outcome.isValid) {
      return fail(
        'drift',
        `exact Mek ignore token "${ignored.token}" was rejected (${ignored.outcome.errors.join('; ')})`,
      );
    }
  }

  for (const nearMiss of mekNearMisses) {
    const expectedNearMissErr = expectedFailedErrorFor(
      'mech',
      'mek',
      nearMiss.token,
    );
    const check = classifyOutcomeIntegrity(
      nearMiss.outcome,
      `${spec.subtype} mek-near-miss(${nearMiss.token})`,
    );
    if (check) return fail(check.status, check.reason);
    if (nearMiss.outcome.isValid) {
      return fail(
        'drift',
        `Mek ignore near-miss "${nearMiss.token}" was accepted (case-insensitive ignore drift)`,
      );
    }
    const nearMissIssue = classifySpecificUnknownRejection(
      nearMiss.outcome,
      expectedNearMissErr,
      nearMiss.token,
      `${spec.subtype} mek-near-miss(${nearMiss.token})`,
    );
    if (nearMissIssue) return fail(nearMissIssue.status, nearMissIssue.reason);
  }

  return {
    ...baseFields,
    status: 'observed',
    observed: true,
    reason: null,
  };
}

function probeBlkSubtype(
  family: string,
  verifierClass: string,
  spec: IBlkDesignSpec,
  evaluate: (req: IFailedEquipmentEvaluationRequest) => IValidationOutcome,
): ISubtypeFailedEquipmentObservation {
  const owner = ownerForSubtype(spec);
  const config = BLK_MOUNT_PROBE_CONFIG[spec.subtype];
  const profile = deriveBlkFailedEquipmentProfile(spec.subtype);
  const runBlk = (
    probeCase: FailedEquipmentProbeCase,
    blkText: string,
    token: string | null,
    suppliedFailedEquipment?: readonly string[],
  ): IValidationOutcome =>
    evaluate({
      probeCase,
      token,
      request: makeBlkEvaluationRequest(family, verifierClass, spec, blkText),
      ...(suppliedFailedEquipment ? { suppliedFailedEquipment } : {}),
    });

  if (!config || !profile) {
    const empty = runBlk('baseline', spec.underweight, null);
    return {
      subtype: spec.subtype,
      expectedHandler: spec.expectedHandler,
      owner,
      status: 'drift',
      observed: null,
      mountSite: config?.blockTag ?? 'unconfigured',
      validControlItem: config?.validItem ?? 'unconfigured',
      unknownToken: UNKNOWN_FAILED_EQUIPMENT_TOKEN,
      expectedFailedError: '',
      baseline: empty,
      validControl: empty,
      unknown: empty,
      reason: `unconfigured BLK failed-equipment probe for subtype "${spec.subtype}"`,
    };
  }

  const expectedFailedError = expectedFailedErrorFor(
    'blk',
    profile,
    UNKNOWN_FAILED_EQUIPMENT_TOKEN,
  );
  const baseline = runBlk('baseline', spec.underweight, null);
  const validControl = runBlk(
    'valid-control',
    appendToBlkBlock(spec.underweight, config.blockTag, config.validItem),
    config.validItem,
  );
  const unknownBlk = appendToBlkBlock(
    spec.underweight,
    config.blockTag,
    config.unknownLine ?? UNKNOWN_FAILED_EQUIPMENT_TOKEN,
  );

  let protoMekLoaderNegativeControl: IValidationOutcome | undefined;
  let unknown: IValidationOutcome;
  if (config.isProtoMekLoaderBoundary) {
    protoMekLoaderNegativeControl = runBlk(
      'protomek-loader-unknown',
      unknownBlk,
      UNKNOWN_FAILED_EQUIPMENT_TOKEN,
    );
    unknown = runBlk(
      'protomek-supplied-failed',
      spec.underweight,
      UNKNOWN_FAILED_EQUIPMENT_TOKEN,
      [UNKNOWN_FAILED_EQUIPMENT_TOKEN],
    );
  } else {
    unknown = runBlk('unknown', unknownBlk, UNKNOWN_FAILED_EQUIPMENT_TOKEN);
  }

  const baseFields = {
    subtype: spec.subtype,
    expectedHandler: spec.expectedHandler,
    owner,
    mountSite: config.isProtoMekLoaderBoundary
      ? `<${config.blockTag}> (retained raw mount, empty failedEquipment, unavailable-mass refusal; native BLKProtoMekFile.java:216-247 omits addFailedEquipment) + supplied failedEquipment (TestProtoMek.java:265 verifier)`
      : `<${config.blockTag}>`,
    validControlItem: config.validItem,
    unknownToken: UNKNOWN_FAILED_EQUIPMENT_TOKEN,
    expectedFailedError,
    baseline,
    validControl,
    unknown,
    ...(protoMekLoaderNegativeControl ? { protoMekLoaderNegativeControl } : {}),
  };
  const fail = (
    status: Exclude<BehaviorProbeStatus, 'inapplicable' | 'observed'>,
    reason: string,
  ): ISubtypeFailedEquipmentObservation => ({
    ...baseFields,
    status,
    observed: null,
    reason,
  });

  const baseIssue = checkValidControlOutcome(
    baseline,
    `${spec.subtype} baseline`,
    (errors) => `clean underweight baseline rejected (${errors.join('; ')})`,
  );
  if (baseIssue) return fail(baseIssue.status, baseIssue.reason);
  if (baseline.parsedFailedEquipment?.length) {
    return fail(
      'drift',
      `${spec.subtype} baseline: clean baseline populated parsedFailedEquipment (${baseline.parsedFailedEquipment.join('; ')})`,
    );
  }

  const controlIssue = checkValidControlOutcome(
    validControl,
    `${spec.subtype} valid-control`,
    (errors) =>
      `valid control "${config.validItem}" rejected (${errors.join('; ')})`,
  );
  if (controlIssue) return fail(controlIssue.status, controlIssue.reason);
  if (validControl.parsedFailedEquipment?.length) {
    return fail(
      'drift',
      `${spec.subtype} valid-control: valid control "${config.validItem}" populated parsedFailedEquipment (${validControl.parsedFailedEquipment.join('; ')})`,
    );
  }

  if (protoMekLoaderNegativeControl) {
    const loaderIssue = classifyProtoMekLoaderNegativeControl(
      protoMekLoaderNegativeControl,
      expectedFailedError,
      UNKNOWN_FAILED_EQUIPMENT_TOKEN,
      `${spec.subtype} protomek-loader-unknown`,
    );
    if (loaderIssue) return fail(loaderIssue.status, loaderIssue.reason);
  }

  const unknownIssue = classifySpecificUnknownRejection(
    unknown,
    expectedFailedError,
    UNKNOWN_FAILED_EQUIPMENT_TOKEN,
    config.isProtoMekLoaderBoundary
      ? `${spec.subtype} protomek-supplied-failed`
      : `${spec.subtype} unknown`,
    !config.isProtoMekLoaderBoundary,
  );
  if (unknownIssue) return fail(unknownIssue.status, unknownIssue.reason);

  return {
    ...baseFields,
    status: 'observed',
    observed: true,
    reason: null,
  };
}

/**
 * Probe `showFailedEquip` for `(family, verifierClass)` across every concrete
 * subtype in `CELL_DESIGN_SPECS` via actual production MTF/BLK validation.
 */
export function probeCellShowFailedEquip(
  family: string,
  verifierClass: string,
  options: IFailedEquipmentProbeOptions = {},
): IFailedEquipmentCellResult {
  const cellId = `${family}/${verifierClass}`;
  if (verifierClass === 'TestInfantry') {
    return emptyCellResult(
      'showFailedEquip',
      family,
      verifierClass,
      'inapplicable',
      null,
      'inapplicable: TestInfantry.correctEntity (TestInfantry.java:176-307, pin 48fcb2f64) never calls showFailedEquip or hasFailedEquipment',
    );
  }

  const javaPin = FAILED_EQUIPMENT_RULE_PINS[verifierClass] ?? null;
  if (!isBehaviorCellId(cellId) || !javaPin) {
    return emptyCellResult(
      'showFailedEquip',
      family,
      verifierClass,
      'drift',
      javaPin,
      `unknown cell ${cellId} not in pinned showFailedEquip classification`,
    );
  }

  const catalogFailure = checkCatalogForCell(
    'showFailedEquip',
    family,
    verifierClass,
    javaPin,
    options.checkCatalog ?? defaultCheckCatalog,
  );
  if (catalogFailure) return catalogFailure;

  const evaluate = options.evaluate ?? defaultEvaluateFailedEquipment;
  const specs = CELL_DESIGN_SPECS[cellId];
  const observations = specs.map((spec) =>
    spec.kind === 'mech'
      ? probeMechSubtype(family, verifierClass, spec, evaluate)
      : probeBlkSubtype(family, verifierClass, spec, evaluate),
  );

  return aggregateCellObservations(
    'showFailedEquip',
    family,
    verifierClass,
    javaPin,
    observations,
    { requiredValue: true },
  );
}

/**
 * Adapter returning `unit-construction-settings.ts`'s `LocalSetting` contract
 * (`{ value, owner } | { gap }`) for `showFailedEquip`.
 */
export function failedEquipmentBehaviorLocalSetting(
  ctx: Pick<ISettingContext, 'family' | 'verifierClass'>,
  options: IFailedEquipmentProbeOptions = {},
): LocalSetting {
  return toBehaviorLocalSetting(
    'showFailedEquip',
    ctx.family,
    ctx.verifierClass,
    probeCellShowFailedEquip(ctx.family, ctx.verifierClass, options),
  );
}

/** Probe every pinned `(family, verifierClass)` cell for `showFailedEquip`. */
export function probeAllFailedEquipmentCells(
  options: IFailedEquipmentProbeOptions = {},
): Record<BehaviorCellId, IFailedEquipmentCellResult> {
  return probeCellsById(BEHAVIOR_CELL_IDS, (family, verifierClass) =>
    probeCellShowFailedEquip(family, verifierClass, options),
  );
}
