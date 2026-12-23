/**
 * Shared Java `Ceil` classifier, pinned rule citations, and discriminating
 * boundary probe runner for `scripts/unit-parity/unit-construction-ceiling-behavior.ts`.
 *
 * Pinned reference commits (`config/reference-policy/derivation.json` `goalPins`):
 * - megamek:    `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - megameklab: `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 * - mm-data:    `50f7efef0c9f775b0258f8283525ed4f906e1985`
 * - mekhq:      `e7adc2c6f3b17ec8ad243d30843e22207fe935e4`
 */

export const CEILING_GOAL_PINS = {
  megamek: '48fcb2f64a1b3f2d575707ce5653dad64927b587',
  megameklab: '62bf19360382049e2e6a1e8f24e859e27bdc5878',
  mmData: '50f7efef0c9f775b0258f8283525ed4f906e1985',
  mekhq: 'e7adc2c6f3b17ec8ad243d30843e22207fe935e4',
} as const;

const MM = CEILING_GOAL_PINS.megamek;

/** All 5 enum constants in pinned MegaMek `Ceil.java:37-42`. */
export const JAVA_CEIL_INCREMENTS = [
  'TON',
  'HALF_TON',
  'QUARTER_TON',
  'TENTH_TON',
  'KILO',
] as const;

export type JavaCeilIncrement = (typeof JAVA_CEIL_INCREMENTS)[number];

/** `Ceil.multiplier` values from pinned MegaMek `Ceil.java:38-42`. */
const CEIL_MULTIPLIERS: Readonly<Record<JavaCeilIncrement, number>> = {
  TON: 1.0,
  HALF_TON: 2.0,
  QUARTER_TON: 4.0,
  TENTH_TON: 10.0,
  KILO: 1000.0,
};

const THREE_STEP_OBSERVE_SET: ReadonlySet<JavaCeilIncrement> = new Set([
  'TON',
  'HALF_TON',
  'KILO',
]);

export const CEIL_TOLERANCE = 1e-9;

export type ObserveCeilingFn = (
  raw: number,
  ours: number,
) => string | undefined;

export interface ICeilingRulePin {
  readonly megamekCommit: string;
  readonly site: string;
  readonly xmlSite: string;
  readonly note: string;
}

/**
 * Exact Java consumer call sites and XML/default origins verified against
 * `config/reference-policy/derivation.json` `goalPins.megamek` (`48fcb2f64a1b...`).
 */
export const CEILING_RULE_PINS: Readonly<Record<string, ICeilingRulePin>> = {
  'TestTank:getWeightCeilingStructure': {
    megamekCommit: MM,
    site: 'TestEntity.java:567-569 -> Structure.java:57-109 (TestTank.java:87-95; TestEntity.java:197-203,339-349)',
    xmlSite: 'TestXMLOption.java:103-105,270-271; UnitVerifierOptions.xml:123',
    note: 'TestTank inherits TestEntity.getWeightStructure(), calling Structure.getWeightStructure(..., getWeightCeilingStructure()) via TestEntity.ceilMaxHalf',
  },
  'TestAero:getWeightCeilingArmor': {
    megamekCommit: MM,
    site: 'TestAero.java:1105-1107 -> TestEntity.java:600-616 (BLKAeroSpaceFighterFile.java:147-165; TestEntity.java:206-208,339-349)',
    xmlSite: 'TestXMLOption.java:108-110,273-274; EntityVerifier.java:88-89',
    note: 'Patchwork AeroSpaceFighter calls getWeightAllocatedArmor() -> TestEntity.ceilMaxHalf(armorWeight, getWeightCeilingArmor()); BLKConvFighterFile.java:124-150 has no patchwork loader',
  },
  'TestMek:getWeightCeilingPowerAmp': {
    megamekCommit: MM,
    site: 'TestMek.java:203-223 -> TestEntity.ceil(powerAmpWeight / 10f, getWeightCeilingPowerAmp()) (TestEntity.java:241-243,339-341)',
    xmlSite:
      'TestXMLOption.java:143-145,290-291 (native default for absent XML /mek/ceilWeight/poweramp)',
    note: 'Applies to ICE, Fuel Cell, and no-engine Meks with energy weapons; calls TestEntity.ceil directly (not ceilMaxHalf)',
  },
  'TestSupportVehicle:getWeightCeilingArmor': {
    megamekCommit: MM,
    site: 'TestSupportVehicle.java:773-774 -> TestEntity.java:1017-1018 -> TestEntity.java:600-616 (BLKFile.java:484-499; BLKSupportTankFile.java:107; BLKFixedWingSupportFile.java:108)',
    xmlSite:
      'TestXMLOption.java:108-110,273-274; UnitVerifierOptions.xml:124 via TestEntity.java:147-148 (tankOption for both ground SV and FixedWingSupport)',
    note: 'Patchwork support vehicles load per-location BAR/armor tags via loadSVArmor and inherit TestEntity.getWeightAllocatedArmor(); BLKFile.java:488 starts at i=1, skipping FixedWingSupport Nose (loc=0), while uniform SV armor uses RoundWeight.standard (TestSupportVehicle.java:1562-1565; Entity.java:13145-13164; RoundWeight.java:64-66)',
  },
  'TestMek:getWeightCeilingGyro': {
    megamekCommit: MM,
    site: 'TestMek.java:249-263 -> TestEntity.ceil(retVal, getWeightCeilingGyro()) (TestEntity.java:226-228,339-341)',
    xmlSite: 'TestXMLOption.java:128-130,294-295; UnitVerifierOptions.xml:29',
    note: 'Pre-ceiling retVal = ceil(rating / 100) * mult (mult in {0, 0.5, 1, 1.5, 2}) is always a multiple of 0.5 t, so HALF_TON/QUARTER_TON/TENTH_TON/KILO are mathematically indistinguishable',
  },
};

export interface IHandledCeilingCell {
  readonly key:
    | 'getWeightCeilingStructure'
    | 'getWeightCeilingArmor'
    | 'getWeightCeilingPowerAmp'
    | 'getWeightCeilingGyro';
  readonly family: string;
  readonly verifierClass: string;
}

export const HANDLED_CEILING_CELLS: readonly IHandledCeilingCell[] = [
  {
    key: 'getWeightCeilingStructure',
    family: 'vehicles',
    verifierClass: 'TestTank',
  },
  {
    key: 'getWeightCeilingArmor',
    family: 'aerospace',
    verifierClass: 'TestAero',
  },
  {
    key: 'getWeightCeilingPowerAmp',
    family: 'battlemechs',
    verifierClass: 'TestMek',
  },
  {
    key: 'getWeightCeilingArmor',
    family: 'aerospace',
    verifierClass: 'TestSupportVehicle',
  },
  {
    key: 'getWeightCeilingArmor',
    family: 'vehicles',
    verifierClass: 'TestSupportVehicle',
  },
  {
    key: 'getWeightCeilingGyro',
    family: 'battlemechs',
    verifierClass: 'TestMek',
  },
] as const;

export type CeilingProbeStatus =
  | 'observed'
  | 'blocked'
  | 'unobservable'
  | 'drift';

export interface ICeilingStimulusObservation {
  readonly label: string;
  readonly kind:
    | 'discriminating'
    | 'exact-boundary'
    | 'negative-control'
    | 'sensitivity-control'
    | 'domain-sweep';
  readonly raw: number;
  readonly observed: number | null;
  readonly matchingSteps: readonly JavaCeilIncrement[];
  readonly distinguishesAllFive: boolean;
  readonly passed: boolean;
  readonly detail: string;
}

export interface ICeilingCellProbeResult {
  readonly key: string;
  readonly family: string;
  readonly verifierClass: string;
  readonly status: CeilingProbeStatus;
  readonly value: JavaCeilIncrement | null;
  readonly owner: string | null;
  readonly javaPin: ICeilingRulePin;
  readonly reason: string | null;
  readonly eliminatedCandidates: readonly JavaCeilIncrement[];
  readonly survivingCandidates: readonly JavaCeilIncrement[];
  readonly stimuli: readonly ICeilingStimulusObservation[];
}

/** Raw reference operation, MegaMek 48fcb2f64, TestEntity.java:339-340.
 * Local component guards are tested against it independently. */
export function applyJavaCeil(raw: number, step: JavaCeilIncrement): number {
  const multiplier = CEIL_MULTIPLIERS[step];
  return Math.ceil(raw * multiplier) / multiplier;
}

/** Candidate outputs for all 5 Java `Ceil` increments on a raw weight (t). */
export function probeCeilingCandidateMatrix(
  raw: number,
): Readonly<Record<JavaCeilIncrement, number>> {
  return {
    TON: applyJavaCeil(raw, 'TON'),
    HALF_TON: applyJavaCeil(raw, 'HALF_TON'),
    QUARTER_TON: applyJavaCeil(raw, 'QUARTER_TON'),
    TENTH_TON: applyJavaCeil(raw, 'TENTH_TON'),
    KILO: applyJavaCeil(raw, 'KILO'),
  };
}

/** True iff all 5 Java `Ceil` increments produce 5 pairwise distinct outputs on `raw`. */
export function isDistinguishingRawInput(raw: number): boolean {
  if (!Number.isFinite(raw) || raw <= 0) return false;
  const outputs = JAVA_CEIL_INCREMENTS.map((step) => applyJavaCeil(raw, step));
  for (let i = 0; i < outputs.length; i++) {
    for (let j = i + 1; j < outputs.length; j++) {
      if (Math.abs(outputs[i] - outputs[j]) <= CEIL_TOLERANCE) return false;
    }
  }
  return true;
}

/** All Java `Ceil` increments consistent with `(raw, ours)`. */
export function matchingJavaCeils(
  raw: number,
  ours: number,
): readonly JavaCeilIncrement[] {
  if (!Number.isFinite(raw) || !Number.isFinite(ours)) return [];
  return JAVA_CEIL_INCREMENTS.filter(
    (step) => Math.abs(applyJavaCeil(raw, step) - ours) < CEIL_TOLERANCE,
  );
}

/** Uniquely classify `(raw, ours)` among all 5 Java `Ceil` increments, or `undefined`. */
export function classifyJavaCeil(
  raw: number,
  ours: number,
): JavaCeilIncrement | undefined {
  const hits = matchingJavaCeils(raw, ours);
  return hits.length === 1 ? hits[0] : undefined;
}

export function checkExternalObserveCeiling(
  observe: ObserveCeilingFn | undefined,
  raw: number,
  ours: number,
  expectedStep: JavaCeilIncrement,
): string | null {
  if (!observe) return null;
  const external = observe(raw, ours);
  if (THREE_STEP_OBSERVE_SET.has(expectedStep)) {
    return external === expectedStep
      ? null
      : `injected observeCeiling(${raw}, ${ours}) returned ${JSON.stringify(external)}, disagreeing with ${expectedStep}`;
  }
  return external === undefined || external === expectedStep
    ? null
    : `injected observeCeiling(${raw}, ${ours}) returned ${JSON.stringify(external)}, conflicting with ${expectedStep}`;
}

export interface IDiscriminatingStimulusSpec {
  readonly label: string;
  readonly raw: number;
  readonly evaluate: () =>
    | { readonly ok: true; readonly weight: number; readonly note?: string }
    | { readonly ok: false; readonly reason: string };
}

export interface IBoundaryStimulusSpec {
  readonly label: string;
  readonly raw: number;
  readonly evaluate: () =>
    | { readonly ok: true; readonly weight: number }
    | { readonly ok: false; readonly reason: string };
}

/** Shared runner for provable discriminating + exact-boundary ceiling probes. */
export function runDiscriminatingCeilingProbe(config: {
  readonly key: string;
  readonly family: string;
  readonly verifierClass: string;
  readonly owner: string;
  readonly javaPin: ICeilingRulePin;
  readonly observeCeiling?: ObserveCeilingFn;
  readonly discriminating: readonly IDiscriminatingStimulusSpec[];
  readonly boundaries: readonly IBoundaryStimulusSpec[];
  readonly extraControls?: (candidateStep: JavaCeilIncrement | undefined) => {
    readonly stimuli: readonly ICeilingStimulusObservation[];
    readonly failureReason: string | null;
  };
}): ICeilingCellProbeResult {
  const stimuli: ICeilingStimulusObservation[] = [];
  const fiveWaySteps: Array<JavaCeilIncrement | undefined> = [];
  const partialMatches: Array<{
    label: string;
    observed: number;
    matches: readonly JavaCeilIncrement[];
  }> = [];
  let failureReason: string | null = null;

  for (const item of config.discriminating) {
    const distinguishesAllFive = isDistinguishingRawInput(item.raw);
    let outcome: ReturnType<IDiscriminatingStimulusSpec['evaluate']>;
    try {
      outcome = item.evaluate();
    } catch (error) {
      outcome = { ok: false, reason: `threw ${String(error)}` };
    }
    if (!outcome.ok) {
      failureReason ??= `${item.label}: ${outcome.reason}`;
      stimuli.push({
        label: item.label,
        kind: 'discriminating',
        raw: item.raw,
        observed: null,
        matchingSteps: [],
        distinguishesAllFive,
        passed: false,
        detail: outcome.reason,
      });
      if (distinguishesAllFive) fiveWaySteps.push(undefined);
      continue;
    }
    const matches = matchingJavaCeils(item.raw, outcome.weight);
    const step = matches.length === 1 ? matches[0] : undefined;
    if (distinguishesAllFive) {
      fiveWaySteps.push(step);
      if (!step) {
        failureReason ??= `${item.label}: returned ${outcome.weight} t for raw ${item.raw}, matching [${matches.join(', ')}]`;
      } else {
        const extErr = checkExternalObserveCeiling(
          config.observeCeiling,
          item.raw,
          outcome.weight,
          step,
        );
        if (extErr) failureReason ??= `${item.label}: ${extErr}`;
      }
    } else if (matches.length === 0) {
      failureReason ??= `${item.label}: returned ${outcome.weight} t for raw ${item.raw}, matching no Java Ceil`;
    } else {
      partialMatches.push({
        label: item.label,
        observed: outcome.weight,
        matches,
      });
    }
    stimuli.push({
      label: item.label,
      kind: 'discriminating',
      raw: item.raw,
      observed: outcome.weight,
      matchingSteps: matches,
      distinguishesAllFive,
      passed:
        matches.length > 0 && (!distinguishesAllFive || step !== undefined),
      detail: `${outcome.note ? `${outcome.note}; ` : ''}ours=${outcome.weight} t; matches=[${matches.join(', ')}]`,
    });
  }

  const candidateStep =
    fiveWaySteps.length > 0 &&
    fiveWaySteps.every((s) => s !== undefined && s === fiveWaySteps[0])
      ? fiveWaySteps[0]
      : undefined;

  if (candidateStep && !failureReason) {
    for (const partial of partialMatches) {
      if (!partial.matches.includes(candidateStep)) {
        failureReason = `${partial.label} returned ${partial.observed} t, disagreeing with ${candidateStep}`;
        break;
      }
    }
  }

  for (const bound of config.boundaries) {
    let outcome: ReturnType<IBoundaryStimulusSpec['evaluate']>;
    try {
      outcome = bound.evaluate();
    } catch (error) {
      outcome = { ok: false, reason: `threw ${String(error)}` };
    }
    const expected = candidateStep
      ? applyJavaCeil(bound.raw, candidateStep)
      : bound.raw;
    const ok =
      outcome.ok &&
      Number.isFinite(outcome.weight) &&
      Math.abs(outcome.weight - expected) < CEIL_TOLERANCE;
    if (!ok) {
      failureReason ??= `${bound.label}: expected ${expected} t under ${candidateStep ?? 'exact'}, got ${outcome.ok ? `${outcome.weight} t` : outcome.reason}`;
    }
    stimuli.push({
      label: bound.label,
      kind: 'exact-boundary',
      raw: bound.raw,
      observed: outcome.ok ? outcome.weight : null,
      matchingSteps: outcome.ok
        ? matchingJavaCeils(bound.raw, outcome.weight)
        : [],
      distinguishesAllFive: false,
      passed: ok,
      detail: outcome.ok
        ? `ours=${outcome.weight} t; expected=${expected} t`
        : outcome.reason,
    });
  }

  if (config.extraControls) {
    const extra = config.extraControls(candidateStep);
    stimuli.push(...extra.stimuli);
    if (extra.failureReason) failureReason ??= extra.failureReason;
  }

  const uniqueSteps = new Set(
    fiveWaySteps.filter((s): s is JavaCeilIncrement => s !== undefined),
  );
  if (
    failureReason ||
    fiveWaySteps.length === 0 ||
    fiveWaySteps.some((s) => s === undefined) ||
    uniqueSteps.size !== 1
  ) {
    return {
      key: config.key,
      family: config.family,
      verifierClass: config.verifierClass,
      status: 'drift',
      value: null,
      owner: null,
      javaPin: config.javaPin,
      reason:
        failureReason ??
        `discriminating stimuli did not agree on a single Java Ceil increment (observed: ${fiveWaySteps.map(String).join(', ')})`,
      eliminatedCandidates: [],
      survivingCandidates: [...uniqueSteps],
      stimuli,
    };
  }

  const [step] = [...uniqueSteps];
  return {
    key: config.key,
    family: config.family,
    verifierClass: config.verifierClass,
    status: 'observed',
    value: step,
    owner: config.owner,
    javaPin: config.javaPin,
    reason: null,
    eliminatedCandidates: JAVA_CEIL_INCREMENTS.filter((c) => c !== step),
    survivingCandidates: [step],
    stimuli,
  };
}
