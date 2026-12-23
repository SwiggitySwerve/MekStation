/**
 * Reconstruct additive terms, handoffs and final rule steps for one source.
 * Do not feed any of this evidence back into the calculators or their inputs.
 * @spec openspec/changes/harden-unit-and-combat-rules/specs/construction-rules-core/spec.md
 */
import type { buildWeightReport } from './unit-construction-weights';

import { UnitType } from '../packages/engine/src/types/unit/BattleMechInterfaces';
import { roundStandardConstructionMass } from '../packages/engine/src/utils/construction/roundedMass';
import { isSmallSupportVehicle } from '../packages/engine/src/utils/construction/vehicle/engine';
import { ceilSupportWeight } from '../packages/engine/src/utils/construction/vehicle/supportRounding';
import { roundTonnage } from '../packages/engine/src/utils/physical/tonnage';
import {
  ceilToHalfTon,
  ceilVerifierHalfTon,
  roundWeightToNearestKg,
} from '../packages/engine/src/utils/physical/weightUtils';
import {
  calculationStage,
  type ICalculationStage,
  type ICalculationStageInput,
} from '../packages/engine/src/utils/validation/calculationAudit';
import {
  usesKilogramStandard,
  type IUnitOverweightContext,
} from '../packages/engine/src/utils/validation/unitWeight';
import {
  EXPECTED_UNIT,
  QUANTITY_KEYS,
  type buildQuantityReport,
  type QuantityKey,
} from './unit-construction-quantities';

export type WeightRow = ReturnType<typeof buildWeightReport>['rows'][number];
export type QuantityRow = ReturnType<
  typeof buildQuantityReport
>['rows'][number];
type Value = number | undefined | null;
type Operands = Record<string, Value>;

function sum(inputs: Operands): number | undefined {
  const values = Object.values(inputs);
  if (!values.length) return undefined;
  let total = 0;
  for (const value of values) {
    if (value == null) return undefined;
    total += value;
  }
  return total;
}

function mass(
  input: Omit<ICalculationStageInput, 'unit' | 'policy'>,
  policy: 'binary64' | 'tonnage' = 'binary64',
): ICalculationStage {
  return calculationStage({ ...input, unit: 't', policy });
}

/**
 * Single verifier-class check for kilogram-standard construction families,
 * delegated to shared `usesKilogramStandard`.
 * MegaMek 48fcb2f64a1b: RoundWeight.java:84-96, TestEntity.java:997-1000,2069-2074,
 * EntityWeightClass.java:76,80-99, FixedWingSupport.java:57,131-133.
 */
export function isKilogramVerifier(
  verifierClass: string,
  design: Value,
): boolean {
  return usesKilogramStandard(
    typeof design === 'number' ? design : Number.NaN,
    overweightContextForVerifier(verifierClass),
  );
}

/**
 * Map a pinned verifier class to unit-weight classification facts without
 * misidentifying combat vehicles (`TestTank`) as support or losing aerospace
 * Fixed-Wing Support (`TestSupportVehicle`).
 * MegaMek 48fcb2f64a1b: TestEntity.java:137-163, FixedWingSupport.java:57,131-133.
 */
export function overweightContextForVerifier(
  verifierClass: string,
): IUnitOverweightContext {
  switch (verifierClass) {
    case 'TestSupportVehicle':
      return { unitType: UnitType.SUPPORT_VEHICLE, isSupportVehicle: true };
    case 'TestBattleArmor':
      return { unitType: UnitType.BATTLE_ARMOR };
    case 'TestProtoMek':
      return { unitType: UnitType.PROTOMECH };
    case 'TestMek':
      return { unitType: UnitType.BATTLEMECH };
    case 'TestTank':
      return { unitType: UnitType.VEHICLE, isSupportVehicle: false };
    case 'TestAero':
      return { unitType: UnitType.AEROSPACE };
    case 'TestSmallCraft':
      return { unitType: UnitType.SMALL_CRAFT };
    case 'TestAdvancedAerospace':
      return { unitType: UnitType.JUMPSHIP };
    default:
      return {};
  }
}

/** Preserve every raw operand. Compare a declared lump only once and show
 * overlap or missing keys explicitly, even if their value would have been zero.
 * Native terms and quantities can affect later ceilings or kilogram limits.
 * Completed mass keeps kilogram precision for proven kg-standard families and
 * hundredth-ton precision for ton-standard families. */
function additiveStages(
  weight: WeightRow,
  kilogramPrecision: boolean,
): ICalculationStage[] {
  const stages: ICalculationStage[] = [];
  const local =
    weight.local && !('failure' in weight.local) ? weight.local : null;
  const reason =
    weight.local && 'failure' in weight.local
      ? weight.local.failure
      : (local?.unavailable ?? weight.unavailable ?? undefined);
  const javaInputs: Operands = Object.fromEntries(
    weight.terms.map((t) => [t.key, t.java]),
  );
  const localInputs: Operands = { ...local?.terms };
  const members = new Map<string, string>();
  const overlaps = new Set<string>();
  const groups = Object.entries(local?.groups ?? {});
  for (const [name, group] of groups) {
    for (const key of group.members) {
      if (members.has(key) || Object.hasOwn(localInputs, key))
        overlaps.add(key);
      members.set(key, name);
    }
  }
  for (const term of weight.terms) {
    if (members.has(term.key)) continue;
    // The normal comparator resolves Java's allocated-armor alias. A direct
    // observation retains NaN and infinity until the stage records rejection.
    const actual = Object.hasOwn(localInputs, term.key)
      ? localInputs[term.key]
      : term.ours;
    stages.push(
      mass({
        id: 'mass.term.' + term.key,
        rule: 'Pinned additive term vs measured component',
        expected: term.java,
        actual,
        reason: local?.gaps?.[term.key] ?? reason,
      }),
    );
  }
  for (const [name, group] of groups) {
    const inputs = Object.fromEntries(
      group.members.map((key) => [key, javaInputs[key]]),
    );
    const missing = group.members.filter(
      (key) => !Object.hasOwn(javaInputs, key),
    );
    const repeated = group.members.filter((key) => overlaps.has(key));
    const problems = [
      ...(missing.length
        ? ['Missing group members: ' + missing.join(', ')]
        : []),
      ...(repeated.length
        ? ['Overlapping group members: ' + repeated.join(', ')]
        : []),
    ];
    stages.push(
      mass({
        id: 'mass.group.' + name,
        rule: 'Sum declared Java members before comparison',
        expected: sum(inputs),
        actual: group.ours,
        inputs,
        ...(problems.length ? { invalidReason: problems.join('. ') } : {}),
      }),
    );
    localInputs['group.' + name] = group.ours;
  }
  for (const key of weight.localOnly) {
    stages.push(
      mass({
        id: 'mass.term.' + key,
        rule: 'Local contribution without a Java counterpart',
        actual: localInputs[key],
        expected: undefined,
        reason: 'Local-only term',
      }),
    );
  }
  // A production subtotal is an independent check on its itemization. Only
  // the items participate in the additive sum and the Java term comparison.
  for (const [name, subtotal] of Object.entries(local?.subtotals ?? {})) {
    const inputs = Object.fromEntries(
      subtotal.members.map((key) => [key, local?.terms[key]]),
    );
    const unique = Object.keys(inputs).length;
    stages.push(
      mass({
        id: 'mass.subtotal.' + name,
        rule: 'Production subtotal vs individually measured local components',
        inputs,
        expected: sum(inputs),
        actual: subtotal.ours,
        invalidReason:
          !unique || unique !== subtotal.members.length
            ? 'Subtotal requires a nonempty list of distinct components'
            : undefined,
      }),
    );
  }
  if (local?.verifierStructure !== undefined) {
    stages.push(
      mass({
        id: 'mass.verifierStructure',
        rule: 'Structure.java:65-108 and TestMek.java:118-138, raw verifier ceiling',
        expected: javaInputs.getWeightStructure,
        actual: local.verifierStructure,
      }),
    );
  }
  for (const side of ['java', 'local'] as const) {
    const inputs = side === 'java' ? javaInputs : localInputs;
    const actual = side === 'java' ? weight.total?.java : local?.total;
    stages.push(
      mass({
        id: 'mass.' + side + '.sum',
        rule: 'Unrounded additive terms including declared group totals',
        inputs,
        expected: sum(inputs),
        actual,
        reason: side === 'local' ? reason : undefined,
      }),
    );
  }
  stages.push(
    mass(
      {
        id: 'mass.total',
        rule: kilogramPrecision
          ? 'Completed additive mass at kilogram precision'
          : 'Completed additive mass at design precision',
        expected: weight.total?.java,
        actual: local?.total,
        reason,
      },
      kilogramPrecision ? 'binary64' : 'tonnage',
    ),
  );
  return stages;
}

const STANDARD =
  'TestEntity.java:993-1003,2069-2078, nearest kilogram then half-ton ceiling';
/** Pinned MegaMek 48fcb2f64. Keep the verifier and the local allocation rule
 * distinct, even when they happen to return the same value. */
function finalRule(cls: string, exact: Value, design: Value) {
  switch (cls) {
    case 'TestSupportVehicle': {
      const small = design != null && isSmallSupportVehicle(design);
      const rounded =
        exact == null || design == null
          ? undefined
          : ceilSupportWeight(exact, design);
      return {
        rule:
          'TestSupportVehicle.java:754-764, ' +
          (small ? 'small support kilogram ceiling' : 'raw half-ton ceiling'),
        rounded,
        charge:
          exact == null || design == null
            ? undefined
            : small
              ? rounded
              : roundTonnage(exact),
        chargeRule: small
          ? 'Retain the small support kilogram result'
          : 'Measure the completed sum at 0.01 t',
      };
    }
    case 'TestBattleArmor':
    case 'TestProtoMek':
      return {
        rule: 'TestEntity.java:993-1003,2069-2078, nearest kilogram',
        rounded: exact == null ? undefined : roundWeightToNearestKg(exact),
      };
    case 'TestAero':
    case 'TestSmallCraft':
    case 'TestAdvancedAerospace':
      return {
        rule: STANDARD,
        rounded:
          exact == null ? undefined : roundStandardConstructionMass(exact),
        charge: exact == null ? undefined : roundTonnage(exact),
        chargeRule: 'Measure the completed sum at 0.01 t',
      };
    case 'TestMek':
    case 'TestTank':
      return {
        rule: STANDARD,
        rounded:
          exact == null ? undefined : roundStandardConstructionMass(exact),
      };
    case 'TestInfantry':
      return {
        rule: STANDARD,
        rounded:
          exact == null ? undefined : roundStandardConstructionMass(exact),
        charge: exact == null ? undefined : ceilToHalfTon(exact),
        chargeRule:
          'TestInfantry.java:538-553, local carrying ceiling on the original sum',
      };
    default:
      return {
        rule: 'No known final weight rule for ' + cls,
        rounded: undefined,
      };
  }
}

function handoffStages(
  weight: WeightRow,
  quantity: QuantityRow,
): ICalculationStage[] {
  const stages: ICalculationStage[] = [];
  const local =
    weight.local && !('failure' in weight.local) ? weight.local : null;
  const entries = new Map(quantity.quantities.map((item) => [item.key, item]));
  const value = (key: QuantityKey, side: 'java' | 'local') => {
    const item = entries.get(key);
    return side === 'java' ? item?.java : item?.ours;
  };
  for (const side of ['java', 'local'] as const) {
    const exact = side === 'java' ? weight.total?.java : local?.total;
    const design = value('weightDesign', side);
    const rounded = value('weightRounded', side);
    const prefix = 'mass.' + side + '.';
    stages.push(
      mass({
        id: prefix + 'weightExact',
        rule: 'Unrounded weightTotal to weightExact',
        expected: exact,
        actual: value('weightExact', side),
      }),
    );
    if (side === 'local')
      stages.push(
        mass({
          id: prefix + 'weightRounded',
          rule: 'Native rounded total to weightRounded',
          expected: local?.roundedTotal,
          actual: rounded,
        }),
      );
    const final = finalRule(quantity.verifierClass, exact, design);
    const inputs =
      quantity.verifierClass === 'TestSupportVehicle'
        ? { exact, design }
        : { exact };
    stages.push(
      mass({
        id: prefix + 'rounding',
        rule: final.rule,
        inputs,
        expected: final.rounded,
        actual: rounded,
      }),
    );
    if (side === 'local' && final.chargeRule) {
      stages.push(
        mass({
          id: prefix + 'charge',
          rule: final.chargeRule,
          inputs,
          expected: final.charge,
          actual: local?.chargedTotal,
        }),
      );
    }
    if (quantity.verifierClass === 'TestInfantry') {
      stages.push(
        mass({
          id: prefix + 'design',
          rule: 'TestInfantry.java:538-553, transport ceiling on the original sum',
          inputs: { exact },
          expected: exact == null ? undefined : ceilVerifierHalfTon(exact),
          actual: design,
        }),
      );
    }
  }
  for (const key of QUANTITY_KEYS) {
    const item = entries.get(key);
    const unit = EXPECTED_UNIT[key];
    const invalidReason =
      item?.status === 'reference-invalid'
        ? (item.reason ?? 'Invalid reference')
        : item && item.unit !== unit
          ? 'Unexpected unit ' + item.unit
          : undefined;
    stages.push(
      calculationStage({
        id: 'quantity.' + key,
        unit,
        rule: 'Verifier quantity vs production capture',
        policy: unit === 't' ? 'binary64' : 'integer',
        expected: item?.java,
        actual: item?.ours,
        invalidReason,
        reason: item?.reason ?? undefined,
      }),
    );
  }
  return stages;
}

/** The caller must join by source identity before comparing the two reports. */
export function auditConstruction(
  weight: WeightRow,
  quantity: QuantityRow,
): readonly ICalculationStage[] {
  const design = quantity.quantities.find(
    (item) => item.key === 'weightDesign',
  )?.java;
  const kilogramPrecision = isKilogramVerifier(quantity.verifierClass, design);
  return [
    ...additiveStages(weight, kilogramPrecision),
    ...handoffStages(weight, quantity),
  ];
}
