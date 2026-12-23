import type { IFigure } from './unit-bv-parity';

/**
 * BattleArmor per-suit and squad BV reconstruction stages.
 * Mirrors MegaMek 48fcb2f64 BattleArmorBVCalculator.java:164-221 and
 * scripts/java-reference/bv-terms.ts.
 */
import {
  calculationStage,
  type ICalculationStage,
} from '../../packages/engine/src/utils/validation/calculationAudit';
import {
  auditFieldStages,
  isFiniteNumber,
  isPositiveSafeInteger,
  specsForField,
  stageUnit,
  stepValue,
  sumTwo,
} from './unit-numeric-bv-stages';

const TROOPER_PREFIX = /^trooper\.(\d+)\./;

function hasBattleArmorTerms(terms?: IFigure['terms']): boolean {
  if (!terms) return false;
  return Object.keys(terms).some(
    (key) => key.startsWith('squad.') || TROOPER_PREFIX.test(key),
  );
}

export function isBattleArmorAudit(
  family: string,
  javaTerms?: IFigure['terms'],
  oursTerms?: IFigure['terms'],
): boolean {
  return (
    family === 'battlearmor' ||
    hasBattleArmorTerms(javaTerms) ||
    hasBattleArmorTerms(oursTerms)
  );
}

function extractTrooperTerms(
  terms: IFigure['terms'] | undefined,
  index: number,
): IFigure['terms'] | undefined {
  if (!terms) return undefined;
  const prefix = `trooper.${index}.`;
  const result: Record<string, number | undefined> = {};
  let found = false;
  for (const [key, value] of Object.entries(terms)) {
    if (key.startsWith(prefix)) {
      result[key.slice(prefix.length)] = value;
      found = true;
    }
  }
  return found ? result : undefined;
}

function collectTrooperIndices(
  javaStrength: number | undefined,
  oursStrength: number | undefined,
  javaTerms?: IFigure['terms'],
  oursTerms?: IFigure['terms'],
): number[] {
  const indices = new Set<number>();
  for (const strength of [javaStrength, oursStrength]) {
    if (isPositiveSafeInteger(strength)) {
      for (let i = 1; i <= strength; i++) indices.add(i);
    }
  }
  for (const terms of [javaTerms, oursTerms]) {
    if (!terms) continue;
    for (const key of Object.keys(terms)) {
      const match = TROOPER_PREFIX.exec(key);
      if (match) indices.add(Number(match[1]));
    }
  }
  return [...indices].sort((a, b) => a - b);
}

function reconstructSquadAverage(
  strength: number | undefined,
  bases: ReadonlyMap<number, number | null>,
): number | null {
  if (strength == null) return null;
  if (!isPositiveSafeInteger(strength)) return Number.NaN;
  const values: number[] = [];
  for (let i = 1; i <= strength; i++) {
    const base = bases.get(i) ?? null;
    if (base === null) return null;
    if (!Number.isFinite(base)) return Number.NaN;
    values.push(base);
  }
  // BattleArmorBVCalculator.java:177-196 & scripts/java-reference/bv-terms.ts
  if (new Set(values).size === 1) return values[0];
  return values.reduce((sum, value) => sum + value, 0) / strength;
}

function reconstructSquadFactor(strength: number | undefined): number | null {
  if (strength == null) return null;
  if (!isPositiveSafeInteger(strength)) return Number.NaN;
  // BattleArmorBVCalculator.java:200 & scripts/java-reference/bv-terms.ts
  return (0.9 + 0.1 * strength) * strength;
}

export interface IBattleArmorAuditResult {
  readonly stages: ICalculationStage[];
  readonly handledDetailKeys: ReadonlySet<string>;
  readonly auditSquadBase: (
    javaBase: number | null,
    oursBase: number | null,
  ) => ICalculationStage[];
}

export function auditBattleArmorTroopersAndSquad(
  javaTerms?: IFigure['terms'],
  oursTerms?: IFigure['terms'],
): IBattleArmorAuditResult {
  const stages: ICalculationStage[] = [];
  const handledDetailKeys = new Set<string>([
    'squad.strength',
    'squad.averageBV',
    'squad.factor',
  ]);
  const javaStrength = javaTerms?.['squad.strength'];
  const oursStrength = oursTerms?.['squad.strength'];
  const nonPositiveStrength =
    (isFiniteNumber(javaStrength) && javaStrength <= 0) ||
    (isFiniteNumber(oursStrength) && oursStrength <= 0);

  stages.push(
    calculationStage({
      id: 'bv.ba.squad.strength',
      unit: 'count',
      rule: 'Compare BattleArmor shooting strength (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:180,196)',
      policy: 'integer',
      expected: javaStrength,
      actual: oursStrength,
      ...(nonPositiveStrength
        ? {
            inputs: { positiveStrength: Number.NaN },
            reason: 'BattleArmor squad strength must be a positive integer',
          }
        : {}),
    }),
  );

  const summarySpecs = specsForField('baseBV');
  const perSuitStageKeys = [
    ...specsForField('defensiveValue'),
    ...specsForField('offensiveValue'),
    ...summarySpecs,
  ].map((spec) => spec.key);
  const javaBases = new Map<number, number | null>();
  const oursBases = new Map<number, number | null>();

  for (const index of collectTrooperIndices(
    javaStrength,
    oursStrength,
    javaTerms,
    oursTerms,
  )) {
    const keyPrefix = `trooper.${index}.`;
    const idPrefix = `bv.ba.trooper.${index}.`;
    for (const stageKey of perSuitStageKeys) {
      handledDetailKeys.add(`${keyPrefix}${stageKey}`);
    }
    handledDetailKeys.add(`${keyPrefix}defensiveValue`);
    handledDetailKeys.add(`${keyPrefix}offensiveValue`);
    handledDetailKeys.add(`${keyPrefix}baseBV`);

    const javaSuit = extractTrooperTerms(javaTerms, index);
    const oursSuit = extractTrooperTerms(oursTerms, index);
    const def = auditFieldStages({
      field: 'defensiveValue',
      idPrefix,
      javaTerms: javaSuit,
      oursTerms: oursSuit,
      javaObserved: javaSuit?.defensiveValue,
      oursObserved: oursSuit?.defensiveValue,
    });
    const off = auditFieldStages({
      field: 'offensiveValue',
      idPrefix,
      javaTerms: javaSuit,
      oursTerms: oursSuit,
      javaObserved: javaSuit?.offensiveValue,
      oursObserved: oursSuit?.offensiveValue,
    });
    stages.push(...def.stages, ...off.stages);

    let javaTrooperBase = sumTwo(def.javaReconstructed, off.javaReconstructed);
    let oursTrooperBase = sumTwo(def.oursReconstructed, off.oursReconstructed);
    const javaBaseInputs: Record<string, number | null | undefined> = {
      defensiveValue: def.javaReconstructed,
      offensiveValue: off.javaReconstructed,
    };
    const oursBaseInputs: Record<string, number | null | undefined> = {
      defensiveValue: def.oursReconstructed,
      offensiveValue: off.oursReconstructed,
    };

    for (const spec of summarySpecs) {
      const javaVal = javaSuit?.[spec.key];
      const oursVal = oursSuit?.[spec.key];
      javaBaseInputs[spec.key] = javaVal;
      oursBaseInputs[spec.key] = oursVal;
      stages.push(
        calculationStage({
          id: `${idPrefix}stage.${spec.key}`,
          unit: stageUnit(spec.operation),
          rule: `Compare BattleArmor trooper ${index} ${spec.method} (${spec.operation}) (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:209-221)`,
          policy: 'binary64',
          expected: javaVal,
          actual: oursVal,
        }),
      );
      javaTrooperBase = stepValue(javaTrooperBase, javaVal, spec.operation);
      oursTrooperBase = stepValue(oursTrooperBase, oursVal, spec.operation);
    }

    javaBases.set(index, javaTrooperBase);
    oursBases.set(index, oursTrooperBase);

    stages.push(
      calculationStage({
        id: `${idPrefix}reconstruct.java.baseBV`,
        unit: 'BV',
        rule: `Reconstruct Java BattleArmor trooper ${index} baseBV (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:209-221)`,
        policy: 'binary64',
        expected: javaSuit?.baseBV,
        actual: javaTrooperBase,
        inputs: javaBaseInputs,
      }),
      calculationStage({
        id: `${idPrefix}reconstruct.ours.baseBV`,
        unit: 'BV',
        rule: `Reconstruct local BattleArmor trooper ${index} baseBV (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:209-221)`,
        policy: 'binary64',
        expected: oursTrooperBase,
        actual: oursSuit?.baseBV,
        inputs: oursBaseInputs,
      }),
      calculationStage({
        id: `${idPrefix}baseBV`,
        unit: 'BV',
        rule: `Compare BattleArmor trooper ${index} baseBV (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:209-221)`,
        policy: 'binary64',
        expected: javaSuit?.baseBV,
        actual: oursSuit?.baseBV,
      }),
    );
  }

  const javaAvgExpected = reconstructSquadAverage(javaStrength, javaBases);
  const oursAvgExpected = reconstructSquadAverage(oursStrength, oursBases);
  const javaAvgObs = javaTerms?.['squad.averageBV'];
  const oursAvgObs = oursTerms?.['squad.averageBV'];
  const javaFactorExpected = reconstructSquadFactor(javaStrength);
  const oursFactorExpected = reconstructSquadFactor(oursStrength);
  const javaFactorObs = javaTerms?.['squad.factor'];
  const oursFactorObs = oursTerms?.['squad.factor'];

  stages.push(
    calculationStage({
      id: 'bv.ba.reconstruct.java.squad.averageBV',
      unit: 'BV',
      rule: 'Reconstruct Java BattleArmor squad average BV from trooper bases (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:177-196)',
      policy: 'binary64',
      expected: javaAvgObs,
      actual: javaAvgExpected,
      inputs: { squadStrength: javaStrength },
    }),
    calculationStage({
      id: 'bv.ba.reconstruct.ours.squad.averageBV',
      unit: 'BV',
      rule: 'Reconstruct local BattleArmor squad average BV from trooper bases (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:177-196)',
      policy: 'binary64',
      expected: oursAvgExpected,
      actual: oursAvgObs,
      inputs: { squadStrength: oursStrength },
    }),
    calculationStage({
      id: 'bv.ba.squad.averageBV',
      unit: 'BV',
      rule: 'Compare BattleArmor squad average BV (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:196)',
      policy: 'binary64',
      expected: javaAvgObs,
      actual: oursAvgObs,
    }),
    calculationStage({
      id: 'bv.ba.reconstruct.java.squad.factor',
      unit: 'factor',
      rule: 'Reconstruct Java BattleArmor squad size factor (0.9 + 0.1 * strength) * strength (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:200)',
      policy: 'binary64',
      expected: javaFactorObs,
      actual: javaFactorExpected,
      inputs: { squadStrength: javaStrength },
    }),
    calculationStage({
      id: 'bv.ba.reconstruct.ours.squad.factor',
      unit: 'factor',
      rule: 'Reconstruct local BattleArmor squad size factor (0.9 + 0.1 * strength) * strength (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:200)',
      policy: 'binary64',
      expected: oursFactorExpected,
      actual: oursFactorObs,
      inputs: { squadStrength: oursStrength },
    }),
    calculationStage({
      id: 'bv.ba.squad.factor',
      unit: 'factor',
      rule: 'Compare BattleArmor squad size factor (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:200)',
      policy: 'binary64',
      expected: javaFactorObs,
      actual: oursFactorObs,
    }),
  );

  const auditSquadBase = (
    javaBase: number | null,
    oursBase: number | null,
  ): ICalculationStage[] => [
    calculationStage({
      id: 'bv.ba.reconstruct.java.squad.baseBV',
      unit: 'BV',
      rule: 'Reconstruct Java BattleArmor squad baseBV from squad.averageBV * squad.factor (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:203)',
      policy: 'binary64',
      expected: javaBase,
      actual: stepValue(javaAvgObs ?? null, javaFactorObs, '*'),
      inputs: { squadAverageBV: javaAvgObs, squadFactor: javaFactorObs },
    }),
    calculationStage({
      id: 'bv.ba.reconstruct.ours.squad.baseBV',
      unit: 'BV',
      rule: 'Reconstruct local BattleArmor squad baseBV from squad.averageBV * squad.factor (MegaMek 48fcb2f64 BattleArmorBVCalculator.java:203)',
      policy: 'binary64',
      expected: stepValue(oursAvgObs ?? null, oursFactorObs, '*'),
      actual: oursBase,
      inputs: { squadAverageBV: oursAvgObs, squadFactor: oursFactorObs },
    }),
  ];

  return { stages, handledDetailKeys, auditSquadBase };
}
