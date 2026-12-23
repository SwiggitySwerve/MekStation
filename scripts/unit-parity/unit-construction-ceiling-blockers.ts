/**
 * Grounded dynamic probes for:
 * - `aerospace/TestSupportVehicle` `getWeightCeilingArmor` (blocked, FWS patchwork fail-closed)
 * - `vehicles/TestSupportVehicle`  `getWeightCeilingArmor` (provable, patchwork)
 * - `battlemechs/TestMek`          `getWeightCeilingGyro`  (half-integer domain)
 */
import { BlkParserService } from '../../packages/engine/src/services/conversion/BlkParserService';
import { measureSupportVehicle } from '../../packages/engine/src/services/units/handlers/supportRegistryMass';
import { SupportVehicleUnitHandler } from '../../packages/engine/src/services/units/handlers/SupportVehicleUnitHandler';
import { GyroType } from '../../packages/engine/src/types/construction/GyroType';
import { computeFixedWingSupportWeight } from '../../packages/engine/src/utils/construction/aerospace/fixedWingSupportWeight';
import { FWS_PATCHWORK_UNSUPPORTED_REASON } from '../../packages/engine/src/utils/construction/aerospace/fwsArmorIdentity';
import { calculateGyroWeight } from '../../packages/engine/src/utils/construction/gyroCalculations';
import {
  applyJavaCeil,
  CEIL_TOLERANCE,
  CEILING_RULE_PINS,
  checkExternalObserveCeiling,
  isDistinguishingRawInput,
  JAVA_CEIL_INCREMENTS,
  matchingJavaCeils,
  runDiscriminatingCeilingProbe,
  type ICeilingCellProbeResult,
  type ICeilingStimulusObservation,
  type JavaCeilIncrement,
  type ObserveCeilingFn,
} from './unit-construction-ceiling-core';

export interface ICeilingBlockerProbeOptions {
  readonly observeCeiling?: ObserveCeilingFn;
  readonly overrides?: {
    readonly calculateGyroWeight?: typeof calculateGyroWeight;
    readonly computeFixedWingSupportWeight?: typeof computeFixedWingSupportWeight;
    readonly parseSupportTankPatchworkArmor?: (
      blkText: string,
    ) => number | null;
  };
}

// --- TestSupportVehicle :: getWeightCeilingArmor (patchwork) -----------------

const GROUND_SV_PATCHWORK_OWNER =
  'packages/engine/src/services/units/handlers/SupportVehicleUnitHandler.ts:199-209 parseTypeSpecificFields -> packages/engine/src/utils/construction/vehicle/supportWeight.ts:165-181 computeSupportVehicleWeight -> packages/engine/src/utils/construction/vehicle/supportPatchworkArmor.ts:384-499 extractSupportPatchworkArmor/computeSupportPatchworkArmorWeight';

const APA_2_RAW = 2 / 12;
const ABOVE_1T_MIXED_RAW = 18 / 16 + 1 / (16 * 1.12);

type BlkFieldMap = Readonly<Record<string, string | undefined>>;
type PatchworkLocCode = number | `bar:${number}` | null;

const FWS_LOCS = ['Nose', 'Right Wing', 'Left Wing', 'Aft'] as const;
const TANK_LOCS = ['Front', 'Right', 'Left', 'Rear'] as const;
const VTOL_LOCS = ['Front', 'Right', 'Left', 'Rear', 'Rotor'] as const;
const LST_LOCS = [
  'Front',
  'Front Right',
  'Front Left',
  'Rear Right',
  'Rear Left',
  'Rear',
] as const;

const BASE_SV_HEADER: BlkFieldMap = {
  BlockVersion: '1',
  Version: 'MAM0',
  Model: 'CP-1',
  year: '3145',
  type: 'IS Level 3',
  Tonnage: '50',
  engine_type: '0',
  armor_type: '7',
  structural_tech_rating: '3',
  armor_tech_rating: '3',
  engine_tech_rating: '3',
};

const BASE_FWS_BLK: BlkFieldMap = {
  ...BASE_SV_HEADER,
  UnitType: 'FixedWingSupport',
  Name: 'CeilingProbeFWS',
  motion_type: 'Aerodyne',
  SafeThrust: '4',
  cockpit_type: '0',
  heatsinks: '0',
  sink_type: '0',
  fuel: '20',
};

const BASE_SUPPORT_TANK_BLK: BlkFieldMap = {
  ...BASE_SV_HEADER,
  UnitType: 'SupportTank',
  Name: 'CeilingProbeSV',
  motion_type: 'Tracked',
  cruiseMP: '4',
};

function patchworkArmor(
  locations: readonly string[],
  codes: readonly PatchworkLocCode[],
  points: readonly number[],
): BlkFieldMap {
  const fields: Record<string, string> = { armor: points.join('\n') };
  locations.forEach((loc, idx) => {
    const spec = codes[idx];
    if (spec === null || spec === undefined) return;
    if (typeof spec === 'string') {
      fields[`${loc}_barrating`] = spec.slice(4);
    } else {
      fields[`${loc}_armor_type`] = String(spec);
      fields[`${loc}_armor_tech`] = '0';
    }
  });
  return fields;
}

function editBlk(base: BlkFieldMap, edits: BlkFieldMap): string {
  return Object.entries({ ...base, ...edits })
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
    .join('\n\n');
}

type ArmorEvalOutcome =
  | { readonly ok: true; readonly weight: number; readonly note?: string }
  | { readonly ok: false; readonly reason: string };

function verifyExactArmorTerm(
  armor: number,
  exact: number,
  termSum: number,
  label: string,
): ArmorEvalOutcome {
  if (
    !Number.isFinite(armor) ||
    !Number.isFinite(exact) ||
    !Number.isFinite(termSum) ||
    Math.abs(termSum - exact) >= CEIL_TOLERANCE
  ) {
    return {
      ok: false,
      reason: `exact armor term mismatch: ${label}=${armor}, termSum=${termSum}, exact=${exact}`,
    };
  }
  return {
    ok: true,
    weight: armor,
    note: `${label}=${armor} t; exact=${exact} t`,
  };
}

type FwsBlkEvalOutcome =
  | {
      readonly kind: 'available';
      readonly weight: number;
      readonly note?: string;
    }
  | { readonly kind: 'unavailable'; readonly reason: string }
  | {
      readonly kind: 'exact-mismatch';
      readonly weight: number;
      readonly reason: string;
    }
  | { readonly kind: 'parse-error'; readonly reason: string }
  | { readonly kind: 'threw'; readonly reason: string };

function evalFwsBlk(
  blkText: string,
  fwsCalc: typeof computeFixedWingSupportWeight,
): FwsBlkEvalOutcome {
  const parsedDoc = new BlkParserService().parse(blkText);
  if (!parsedDoc.success) {
    return {
      kind: 'parse-error',
      reason: `FixedWingSupport BLK parse failed: ${parsedDoc.error.errors.join('; ')}`,
    };
  }
  let result: ReturnType<typeof computeFixedWingSupportWeight>;
  try {
    result = fwsCalc(parsedDoc.data.document);
  } catch (error) {
    return {
      kind: 'threw',
      reason: `computeFixedWingSupportWeight threw ${String(error)}`,
    };
  }
  if (!result.available) {
    return { kind: 'unavailable', reason: result.reason };
  }
  const termSum = Object.values(result.terms).reduce((sum, v) => sum + v, 0);
  const verified = verifyExactArmorTerm(
    result.terms.getWeightArmor,
    result.exact,
    termSum,
    'getWeightArmor',
  );
  if (!verified.ok) {
    return {
      kind: 'exact-mismatch',
      weight: result.terms.getWeightArmor,
      reason: verified.reason,
    };
  }
  return {
    kind: 'available',
    weight: verified.weight,
    note: verified.note,
  };
}

function evalGroundPatchworkBlk(
  blkText: string,
  override?: (blkText: string) => number | null,
): ArmorEvalOutcome {
  if (override) {
    const weight = override(blkText);
    return weight !== null && Number.isFinite(weight)
      ? { ok: true, weight }
      : {
          ok: false,
          reason: `parseSupportTankPatchworkArmor returned ${String(weight)}`,
        };
  }
  const parsedDoc = new BlkParserService().parse(blkText);
  if (!parsedDoc.success) {
    return {
      ok: false,
      reason: `SupportVehicle BLK parse failed: ${parsedDoc.error.errors.join('; ')}`,
    };
  }
  const parsedUnit = new SupportVehicleUnitHandler().parse(
    parsedDoc.data.document,
  );
  if (!parsedUnit.success) {
    return {
      ok: false,
      reason: `SupportVehicleUnitHandler rejected BLK: ${parsedUnit.error.errors.join('; ')}`,
    };
  }
  const unit = parsedUnit.data.unit;
  if (!unit.patchworkArmors?.length) {
    return {
      ok: false,
      reason: 'SupportVehicleUnitHandler did not populate patchworkArmors',
    };
  }
  const w = measureSupportVehicle(unit);
  if (w.unresolved.length > 0) {
    return {
      ok: false,
      reason: `unresolved support weights: ${w.unresolved.join('; ')}`,
    };
  }
  const termSum =
    w.engine +
    w.structure +
    w.controls +
    w.heatSinks +
    w.armor +
    w.misc +
    w.miscEquipment +
    w.weapons +
    w.ammo +
    w.powerAmplifiers +
    w.carryingSpace +
    w.armoredComponents +
    w.fuel;
  return verifyExactArmorTerm(w.armor, w.exact, termSum, 'armor');
}

function buildPatchworkExtraControls(config: {
  readonly sensitivityLabel: string;
  readonly standardRes: ArmorEvalOutcome;
  readonly hardenedRes: ArmorEvalOutcome;
  readonly incompleteLabel: string;
  readonly incompleteRes: ArmorEvalOutcome;
}): {
  readonly stimuli: readonly ICeilingStimulusObservation[];
  readonly failureReason: string | null;
} {
  const {
    sensitivityLabel,
    standardRes,
    hardenedRes,
    incompleteLabel,
    incompleteRes,
  } = config;
  const sensitivityOk =
    standardRes.ok &&
    hardenedRes.ok &&
    Math.abs(standardRes.weight - 1.0) < CEIL_TOLERANCE &&
    Math.abs(hardenedRes.weight - 2.0) < CEIL_TOLERANCE;
  const incompleteOk = !incompleteRes.ok;

  const failureReason = !sensitivityOk
    ? `Per-location sensitivity control failed: Standard(16)=${standardRes.ok ? standardRes.weight : standardRes.reason}, Hardened(16)=${hardenedRes.ok ? hardenedRes.weight : hardenedRes.reason}`
    : !incompleteOk
      ? `Incomplete patchwork BLK was accepted (${incompleteRes.weight} t) instead of failing closed`
      : null;

  return {
    failureReason,
    stimuli: [
      {
        label: sensitivityLabel,
        kind: 'sensitivity-control',
        raw: 2.0,
        observed: hardenedRes.ok ? hardenedRes.weight : null,
        matchingSteps: hardenedRes.ok
          ? matchingJavaCeils(2.0, hardenedRes.weight)
          : [],
        distinguishesAllFive: false,
        passed: sensitivityOk,
        detail: `Standard=${standardRes.ok ? standardRes.weight : 'err'} t; Hardened=${hardenedRes.ok ? hardenedRes.weight : 'err'} t`,
      },
      {
        label: incompleteLabel,
        kind: 'negative-control',
        raw: 0,
        observed: incompleteRes.ok ? incompleteRes.weight : null,
        matchingSteps: [],
        distinguishesAllFive: false,
        passed: incompleteOk,
        detail: incompleteRes.ok
          ? `unexpectedly accepted (${incompleteRes.weight} t)`
          : `rejected: ${incompleteRes.reason}`,
      },
    ],
  };
}

function probeFwsPatchworkArmorCeiling(
  options: ICeilingBlockerProbeOptions,
): ICeilingCellProbeResult {
  const javaPin = CEILING_RULE_PINS['TestSupportVehicle:getWeightCeilingArmor'];
  const fwsCalc =
    options.overrides?.computeFixedWingSupportWeight ??
    computeFixedWingSupportWeight;
  const evalFws = (edits: BlkFieldMap) =>
    evalFwsBlk(editBlk(BASE_FWS_BLK, edits), fwsCalc);
  const apaPatchwork = patchworkArmor(FWS_LOCS, [0, 0, 23, 0], [0, 0, 2, 0]);
  const smallSvEdits: BlkFieldMap = {
    Tonnage: '4',
    fuel: '10',
    engine_type: '1',
  };
  const uniformApaEdits: BlkFieldMap = {
    armor_type: '23',
    armor: '0\n0\n2\n0',
  };

  const stimuli: ICeilingStimulusObservation[] = [];
  let failureReason: string | null = null;

  const uniformControls: ReadonlyArray<{
    readonly label: string;
    readonly edits: BlkFieldMap;
    readonly expectedStep: JavaCeilIncrement;
  }> = [
    {
      label:
        'FixedWingSupport 50 t uniform APA baseline: armor_type=23, [0, 0, 2, 0] (raw 1/6 t -> 0.5 t via RoundWeight.NEXT_HALF_TON)',
      edits: uniformApaEdits,
      expectedStep: 'HALF_TON',
    },
    {
      label:
        'FixedWingSupport 4 t small-SV uniform APA control: armor_type=23, [0, 0, 2, 0] (raw 1/6 t -> 0.167 t via RoundWeight.NEXT_KG, refutes getWeightCeilingArmor)',
      edits: { ...smallSvEdits, ...uniformApaEdits },
      expectedStep: 'KILO',
    },
  ];

  for (const control of uniformControls) {
    const expectedWeight = applyJavaCeil(APA_2_RAW, control.expectedStep);
    const outcome = evalFws(control.edits);
    if (outcome.kind === 'available') {
      const matches = matchingJavaCeils(APA_2_RAW, outcome.weight);
      const passed =
        matches.length === 1 &&
        matches[0] === control.expectedStep &&
        Math.abs(outcome.weight - expectedWeight) < CEIL_TOLERANCE;
      if (!passed) {
        failureReason ??= `${control.label}: expected ${expectedWeight} t (${control.expectedStep}), got ${outcome.weight} t (matches=[${matches.join(', ')}])`;
      }
      stimuli.push({
        label: control.label,
        kind: 'discriminating',
        raw: APA_2_RAW,
        observed: outcome.weight,
        matchingSteps: matches,
        distinguishesAllFive: isDistinguishingRawInput(APA_2_RAW),
        passed,
        detail: `${outcome.note ? `${outcome.note}; ` : ''}ours=${outcome.weight} t; expected=${expectedWeight} t (${control.expectedStep}); matches=[${matches.join(', ')}]`,
      });
    } else {
      failureReason ??= `${control.label}: ${outcome.reason}`;
      stimuli.push({
        label: control.label,
        kind: 'discriminating',
        raw: APA_2_RAW,
        observed:
          outcome.kind === 'exact-mismatch' && Number.isFinite(outcome.weight)
            ? outcome.weight
            : null,
        matchingSteps: [],
        distinguishesAllFive: isDistinguishingRawInput(APA_2_RAW),
        passed: false,
        detail: outcome.reason,
      });
    }
  }

  const patchworkRefusalControls: ReadonlyArray<{
    readonly label: string;
    readonly edits: BlkFieldMap;
  }> = [
    {
      label:
        'FixedWingSupport 50 t patchwork refusal control: armor_type=7, [0, 0, 2 APA(23), 0] fails closed with FWS_PATCHWORK_UNSUPPORTED_REASON',
      edits: apaPatchwork,
    },
    {
      label:
        'FixedWingSupport 4 t small-SV patchwork refusal control: armor_type=7, [0, 0, 2 APA(23), 0] fails closed with FWS_PATCHWORK_UNSUPPORTED_REASON',
      edits: { ...smallSvEdits, ...apaPatchwork },
    },
  ];

  for (const control of patchworkRefusalControls) {
    const outcome = evalFws(control.edits);
    const passed =
      outcome.kind === 'unavailable' &&
      outcome.reason === FWS_PATCHWORK_UNSUPPORTED_REASON;
    if (!passed) {
      if (outcome.kind === 'available' || outcome.kind === 'exact-mismatch') {
        failureReason ??= `${control.label}: unexpectedly accepted FWS patchwork (${outcome.weight} t) instead of failing closed with FWS_PATCHWORK_UNSUPPORTED_REASON`;
      } else if (outcome.kind === 'unavailable') {
        failureReason ??= `${control.label}: rejected with unexpected reason ${JSON.stringify(outcome.reason)} instead of ${JSON.stringify(FWS_PATCHWORK_UNSUPPORTED_REASON)}`;
      } else {
        failureReason ??= `${control.label}: ${outcome.reason}`;
      }
    }
    stimuli.push({
      label: control.label,
      kind: 'negative-control',
      raw: APA_2_RAW,
      observed:
        outcome.kind === 'available' ||
        (outcome.kind === 'exact-mismatch' && Number.isFinite(outcome.weight))
          ? outcome.weight
          : null,
      matchingSteps:
        outcome.kind === 'available'
          ? matchingJavaCeils(APA_2_RAW, outcome.weight)
          : [],
      distinguishesAllFive: false,
      passed,
      detail:
        outcome.kind === 'unavailable'
          ? passed
            ? 'rejected with canonical FWS_PATCHWORK_UNSUPPORTED_REASON'
            : `unexpected rejection reason: ${outcome.reason}`
          : outcome.kind === 'available'
            ? `unexpectedly accepted (${outcome.weight} t)`
            : outcome.reason,
    });
  }

  if (failureReason !== null) {
    return {
      key: 'getWeightCeilingArmor',
      family: 'aerospace',
      verifierClass: 'TestSupportVehicle',
      status: 'drift',
      value: null,
      owner: null,
      javaPin,
      reason: failureReason,
      eliminatedCandidates: [],
      survivingCandidates: [],
      stimuli,
    };
  }

  const uniform50tWeight = applyJavaCeil(APA_2_RAW, 'HALF_TON');
  const uniform4tWeight = applyJavaCeil(APA_2_RAW, 'KILO');
  return {
    key: 'getWeightCeilingArmor',
    family: 'aerospace',
    verifierClass: 'TestSupportVehicle',
    status: 'blocked',
    value: null,
    owner: null,
    javaPin,
    reason: `${FWS_PATCHWORK_UNSUPPORTED_REASON} Uniform FWS controls confirm RoundWeight.standard (50 t=${uniform50tWeight} t [HALF_TON], 4 t=${uniform4tWeight} t [KILO]), not TestEntity.getWeightAllocatedArmor()/getWeightCeilingArmor().`,
    eliminatedCandidates: [],
    survivingCandidates: [...JAVA_CEIL_INCREMENTS],
    stimuli,
  };
}

function probeGroundSupportPatchworkArmorCeiling(
  options: ICeilingBlockerProbeOptions,
): ICeilingCellProbeResult {
  const override = options.overrides?.parseSupportTankPatchworkArmor;
  const evalGround = (edits: BlkFieldMap) =>
    evalGroundPatchworkBlk(editBlk(BASE_SUPPORT_TANK_BLK, edits), override);
  const tankApa = patchworkArmor(TANK_LOCS, [23, 0, 0, 0], [2, 0, 0, 0]);

  return runDiscriminatingCeilingProbe({
    key: 'getWeightCeilingArmor',
    family: 'vehicles',
    verifierClass: 'TestSupportVehicle',
    owner: GROUND_SV_PATCHWORK_OWNER,
    javaPin: CEILING_RULE_PINS['TestSupportVehicle:getWeightCeilingArmor'],
    observeCeiling: options.observeCeiling,
    discriminating: [
      {
        label:
          'SupportTank 50 t patchwork APA: [2 APA(23), 0, 0, 0] (raw 1/6 t, separates all 5 Ceil steps)',
        raw: APA_2_RAW,
        evaluate: () => evalGround(tankApa),
      },
      {
        label:
          'SupportTank 4 t small patchwork APA: [2 APA(23), 0, 0, 0] (raw 1/6 t, verifies HALF_TON on <5 t)',
        raw: APA_2_RAW,
        evaluate: () =>
          evalGround({
            ...tankApa,
            Tonnage: '4',
            motion_type: 'Wheeled',
            engine_type: '1',
            fuel: '0.1',
          }),
      },
      {
        label:
          'SupportTank 50 t above-1t mixed: [17 Std, 1 IS-FF, 1 Std, 0] (raw 1.18080357... t)',
        raw: ABOVE_1T_MIXED_RAW,
        evaluate: () =>
          evalGround(patchworkArmor(TANK_LOCS, [0, 1, 0, 0], [17, 1, 1, 0])),
      },
      {
        label:
          'SupportVTOL 30 t patchwork APA: [2 APA(23), 0, 0, 0, 0] (raw 1/6 t, subtype parity)',
        raw: APA_2_RAW,
        evaluate: () =>
          evalGround({
            ...patchworkArmor(VTOL_LOCS, [23, 0, 0, 0, 0], [2, 0, 0, 0, 0]),
            UnitType: 'SupportVTOL',
            Tonnage: '30',
            motion_type: 'VTOL',
            cruiseMP: '6',
          }),
      },
      {
        label:
          'LargeSupportTank 120 t patchwork APA: [2 APA(23), 0, 0, 0, 0, 0] (raw 1/6 t, subtype parity)',
        raw: APA_2_RAW,
        evaluate: () =>
          evalGround({
            ...patchworkArmor(
              LST_LOCS,
              [23, 0, 0, 0, 0, 0],
              [2, 0, 0, 0, 0, 0],
            ),
            UnitType: 'LargeSupportTank',
            Tonnage: '120',
            cruiseMP: '3',
          }),
      },
    ],
    boundaries: [
      {
        label:
          'Sum-before-ceil & exact half-ton boundary: SupportTank [4 Std, 4 Std, 0, 0] (raw 0.5 t)',
        raw: 0.5,
        evaluate: () =>
          evalGround(patchworkArmor(TANK_LOCS, [0, 0, 0, 0], [4, 4, 0, 0])),
      },
      {
        label:
          'Exact whole-ton boundary: SupportTank Front 16 BAR-2 + Right 16 Hardened (raw 3.0 t)',
        raw: 3.0,
        evaluate: () =>
          evalGround(
            patchworkArmor(TANK_LOCS, ['bar:2', 4, 0, 0], [16, 16, 0, 0]),
          ),
      },
    ],
    extraControls: () =>
      buildPatchworkExtraControls({
        sensitivityLabel:
          'Per-location patchwork sensitivity: SupportTank Right 16 pts Standard (1.0 t) vs Hardened (2.0 t)',
        standardRes: evalGround(
          patchworkArmor(TANK_LOCS, [0, 0, 0, 0], [0, 16, 0, 0]),
        ),
        hardenedRes: evalGround(
          patchworkArmor(TANK_LOCS, [0, 4, 0, 0], [0, 16, 0, 0]),
        ),
        incompleteLabel:
          'Negative control: SupportTank patchwork BLK missing <Rear_armor_type> fails closed',
        incompleteRes: evalGround(
          patchworkArmor(TANK_LOCS, [23, 0, 0, null], [2, 0, 0, 0]),
        ),
      }),
  });
}

/** Probe `TestSupportVehicle` patchwork armor (`aerospace` or `vehicles`). */
export function probeSupportVehiclePatchworkArmorCeiling(
  family: 'aerospace' | 'vehicles',
  options: ICeilingBlockerProbeOptions = {},
): ICeilingCellProbeResult {
  return family === 'aerospace'
    ? probeFwsPatchworkArmorCeiling(options)
    : probeGroundSupportPatchworkArmorCeiling(options);
}

// --- battlemechs/TestMek :: getWeightCeilingGyro (mathematical blocker) ------

const GYRO_MULTIPLIERS: Readonly<Record<GyroType, number>> = {
  [GyroType.STANDARD]: 1.0,
  [GyroType.XL]: 0.5,
  [GyroType.COMPACT]: 1.5,
  [GyroType.HEAVY_DUTY]: 2.0,
  [GyroType.SUPERHEAVY]: 2.0,
  [GyroType.NONE]: 0.0,
};

const GYRO_OWNER =
  'packages/engine/src/utils/construction/gyroCalculations.ts:22-38 calculateGyroWeight';

/** Probe `battlemechs/TestMek` `getWeightCeilingGyro` across every `GyroType`. */
export function probeMekGyroCeiling(
  options: ICeilingBlockerProbeOptions = {},
): ICeilingCellProbeResult {
  const javaPin = CEILING_RULE_PINS['TestMek:getWeightCeilingGyro'];
  const calc = options.overrides?.calculateGyroWeight ?? calculateGyroWeight;
  const stimuli: ICeilingStimulusObservation[] = [];
  let surviving = new Set<JavaCeilIncrement>(JAVA_CEIL_INCREMENTS);

  const probePairs: ReadonlyArray<readonly [number, GyroType]> = [
    [250, GyroType.XL],
    [250, GyroType.COMPACT],
    [100, GyroType.XL],
    [230, GyroType.STANDARD],
    [355, GyroType.HEAVY_DUTY],
    [400, GyroType.SUPERHEAVY],
    [250, GyroType.NONE],
  ];

  for (const [rating, gyroType] of probePairs) {
    const raw = Math.ceil(rating / 100) * GYRO_MULTIPLIERS[gyroType];
    let ours: number;
    try {
      ours = calc(rating, gyroType);
    } catch (error) {
      return {
        key: 'getWeightCeilingGyro',
        family: 'battlemechs',
        verifierClass: 'TestMek',
        status: 'drift',
        value: null,
        owner: null,
        javaPin,
        reason: `calculateGyroWeight(${rating}, ${gyroType}) threw ${String(error)}`,
        eliminatedCandidates: [],
        survivingCandidates: [...surviving],
        stimuli,
      };
    }
    const matches = matchingJavaCeils(raw, ours);
    surviving = new Set(matches.filter((step) => surviving.has(step)));
    stimuli.push({
      label: `Gyro rating=${rating}, type=${gyroType} (raw ${raw} t)`,
      kind: 'domain-sweep',
      raw,
      observed: ours,
      matchingSteps: matches,
      distinguishesAllFive: isDistinguishingRawInput(raw),
      passed: matches.length > 0,
      detail: `ours=${ours} t; matches=[${matches.join(', ')}]`,
    });
  }

  const survivingList = JAVA_CEIL_INCREMENTS.filter((step) =>
    surviving.has(step),
  );
  const eliminatedList = JAVA_CEIL_INCREMENTS.filter(
    (step) => !surviving.has(step),
  );

  if (survivingList.length === 1) {
    const [onlyStep] = survivingList;
    const extErr = checkExternalObserveCeiling(
      options.observeCeiling,
      1.5,
      calc(250, GyroType.XL),
      onlyStep,
    );
    return {
      key: 'getWeightCeilingGyro',
      family: 'battlemechs',
      verifierClass: 'TestMek',
      status: extErr ? 'drift' : 'observed',
      value: extErr ? null : onlyStep,
      owner: extErr ? null : GYRO_OWNER,
      javaPin,
      reason: extErr,
      eliminatedCandidates: eliminatedList,
      survivingCandidates: survivingList,
      stimuli,
    };
  }

  return {
    key: 'getWeightCeilingGyro',
    family: 'battlemechs',
    verifierClass: 'TestMek',
    status: survivingList.length === 0 ? 'drift' : 'unobservable',
    value: null,
    owner: null,
    javaPin,
    reason:
      survivingList.length === 0
        ? 'calculateGyroWeight outputs matched no common Java Ceil increment across tested gyro types'
        : `gyro ceiling step mathematically unobservable below HALF_TON: calculateGyroWeight (gyroCalculations.ts:30-37) and TestMek.getWeightGyro (TestMek.java:249-263) only produce half-integer pre-ceiling masses (eliminated=[${eliminatedList.join(', ')}]; indistinguishable=[${survivingList.join(', ')}])`,
    eliminatedCandidates: eliminatedList,
    survivingCandidates: survivingList,
    stimuli,
  };
}
