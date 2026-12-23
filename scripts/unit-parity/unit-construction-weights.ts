/**
 * Opt-in construction weight comparator (row 3.4 W1): MekStation weight terms
 * against the pinned-Java additive maps. Measurement only; a gap is a finding.
 * See unit-bv-parity.md "Opt-in construction weight terms".
 */
import { z } from 'zod';

import type { IBlkDocument } from '../../packages/engine/src/types/formats/BlkFormat';
import type { VehicleWeightBreakdown } from '../../packages/engine/src/utils/construction/vehicle/weightComposition';

import { BlkParserService } from '../../packages/engine/src/services/conversion/BlkParserService';
import {
  areHandlersInitialized,
  initializeUnitTypeHandlers,
} from '../../packages/engine/src/services/units/handlers/initializeHandlers';
import { ProtoMechUnitHandler } from '../../packages/engine/src/services/units/handlers/ProtoMechUnitHandler';
import { measureSupportVehicle } from '../../packages/engine/src/services/units/handlers/supportRegistryMass';
import { SupportVehicleUnitHandler } from '../../packages/engine/src/services/units/handlers/SupportVehicleUnitHandler';
import {
  computeNativeTankWeight,
  computeNativeVTOLWeight,
} from '../../packages/engine/src/services/units/handlers/vehicleHandlerWeight';
import { VehicleUnitHandler } from '../../packages/engine/src/services/units/handlers/VehicleUnitHandler';
import { VTOLUnitHandler } from '../../packages/engine/src/services/units/handlers/VTOLUnitHandler';
import {
  UnitLoaderService,
  type IRawSerializedUnit,
} from '../../packages/engine/src/services/units/unitLoaderService';
import { getUnitTypeRegistry } from '../../packages/engine/src/services/units/UnitTypeRegistry';
import { UnitType } from '../../packages/engine/src/types/unit/BattleMechInterfaces';
import {
  isProtoMech,
  type IProtoMech,
} from '../../packages/engine/src/types/unit/PersonnelInterfaces';
import {
  isSupportVehicle,
  isVehicle,
  isVTOL,
  type ISupportVehicle,
  type IVehicle,
  type IVTOL,
} from '../../packages/engine/src/types/unit/VehicleInterfaces';
import { measureBlkSourceMass } from '../../packages/engine/src/utils/construction/blkSourceMass';
import { computeProtoWeightBreakdown } from '../../packages/engine/src/utils/construction/protomech';
import { calculateVerifierStructureWeight } from '../../packages/engine/src/utils/construction/structureCalculations';
import {
  roundTonnage,
  type MassPrecision,
} from '../../packages/engine/src/utils/physical/tonnage';
import { isValidWeight } from '../../packages/engine/src/utils/physical/weightUtils';
import {
  assessUnitWeight,
  usesKilogramStandard,
} from '../../packages/engine/src/utils/validation/unitWeight';
import {
  buildDeltaReport,
  FAMILIES,
  JavaReference,
  PARITY_REL_LIMIT,
  sourceKey,
  withinOnePercentOfReference,
  type IComputedRow,
} from './unit-bv-parity';
import { renderMechCalculations } from './unit-construction-validity';

interface IWeightMemberSet {
  readonly members: readonly string[];
  readonly ours: number;
}

export type HandlerWeightStatus =
  | 'exact'
  | 'different'
  | 'failed-local'
  | 'nonfinite-local';

/** Public handler live mass remeasurement compared against source mass. */
export interface IHandlerWeightComparison {
  readonly ours: number | null;
  readonly expected: number | null;
  readonly sourceExact: number | null;
  readonly delta: number | null;
  readonly sourceDelta: number | null;
  readonly precision: MassPrecision;
  readonly status: HandlerWeightStatus;
  readonly error?: string;
}

/** Tons. A term the local code cannot produce is simply absent. */
export interface ILocalWeights {
  terms: Record<string, number>;
  /** A lump the local code cannot split; compared against the sum of its members. */
  groups?: Record<string, IWeightMemberSet>;
  /** Independent production totals for terms already present in the additive map. */
  subtotals?: Record<string, IWeightMemberSet>;
  total?: number;
  /** Final rounded mass, where the family owner reports it separately. */
  roundedTotal?: number;
  /** Optional audit observations. Never substituted for the production measurements. */
  chargedTotal?: number;
  verifierStructure?: number;
  /** Public handler live mass remeasurement compared against source mass where valid. */
  handlerWeight?: IHandlerWeightComparison;
  /** The same personnel calculation supplies these fields for the quantity report. */
  personnel?: {
    weightDesign?: number;
    armorPoints?: number;
    gaps?: Partial<
      Record<
        'weightDesign' | 'armorPoints' | 'weightExact' | 'weightRounded',
        string
      >
    >;
  };
  /** Unsupported Java terms, with their local-owner reason; never zero-filled. */
  gaps?: Record<string, string>;
  /** The owner's unresolved inputs, retained verbatim without interpreting names. */
  unresolved?: readonly string[];
  /** Why this row has no local terms at all (no construction seam on main). */
  unavailable?: string;
}
export type LocalWeightFact = ILocalWeights | { failure: string };

const WeightReference = JavaReference.extend({
  construction: z
    .object({
      weightTerms: z.record(z.string(), z.number().finite()).optional(),
      weightTotal: z.number().finite().optional(),
      weightTermsStatus: z
        .object({
          status: z.enum(['unsupported', 'failed']),
          reason: z.string(),
        })
        .optional(),
    })
    .passthrough()
    .optional(),
});
const ExtraRow = z
  .object({
    ...sourceKey,
    construction: z
      .object({
        weightTerms: z.record(z.string(), z.number().finite()),
        weightTotal: z.number().finite(),
        reconstruction: z.object({ ok: z.boolean() }).passthrough(),
      })
      .passthrough(),
  })
  .passthrough();

export const WEIGHT_ABS_TOLERANCE = 1e-9;
export const WEIGHT_REL_TOLERANCE = 1e-12;
/** The spec limit: a differing term must be strictly less than 1% of Java's. */
export const WEIGHT_REL_LIMIT = PARITY_REL_LIMIT;
const ALLOCATED_ARMOR = 'getWeightAllocatedArmor';
const ARMOR = 'getWeightArmor';

type CompareStatus =
  | 'exact'
  | 'within1Pct'
  | 'different'
  | 'missing-local'
  | 'failed-local'
  | 'nonfinite-local'
  | 'missing-reference';
interface IWeightEntry {
  key: string;
  java: number | null;
  ours: number | null;
  delta: number | null;
  relPct: number | null;
  status: CompareStatus | `grouped:${string}`;
}
interface IGroupEntry extends Omit<IWeightEntry, 'key' | 'status'> {
  name: string;
  members: string[];
  status: CompareStatus;
}
interface ICounts {
  compared: number;
  exact: number;
  within1Pct: number;
  different: number;
  missingLocal: number;
  missingReference: number;
  nonfiniteLocal: number;
  failedLocal: number;
  grouped: number;
}
interface IComponent extends ICounts {
  maxAbsDelta: number;
  maxRelPct: number;
}
interface IWeightReport {
  scope: 'construction-weight-terms';
  ok: boolean;
  tolerance: {
    absolute: number;
    relative: number;
    relativeLimit: number;
    rule: string;
  };
  omittedComparisons: string[];
  extraInput: { rows: number; accepted: number };
  pendingInputs: {
    input: string;
    family: string;
    rows: number;
    reason: string;
  }[];
  errors: string[];
  byFamily: Record<
    string,
    Record<
      | 'rows'
      | 'joined'
      | 'nativeMaps'
      | 'extraMaps'
      | 'referenceUnsupported'
      | 'missingReference'
      | 'unjoined'
      | 'matched'
      | 'different'
      | 'incomplete'
      | 'missingLocal'
      | 'failedLocal',
      number
    > & { terms: ICounts }
  >;
  byComponent: Record<string, Record<string, IComponent>>;
  rows: (Pick<
    ReturnType<typeof buildDeltaReport>['rows'][number],
    'path' | 'sha256' | 'sourceSha256' | 'family' | 'joined' | 'status'
  > & {
    referenceSource: string | null;
    unavailable: string | null;
    terms: IWeightEntry[];
    groups: IGroupEntry[];
    total: IWeightEntry | null;
    handlerWeight: IHandlerWeightComparison | null;
    localOnly: string[];
    local: LocalWeightFact | null;
    reason: string | null;
  })[];
}
const noCounts = (): ICounts => ({
  compared: 0,
  exact: 0,
  within1Pct: 0,
  different: 0,
  missingLocal: 0,
  missingReference: 0,
  nonfiniteLocal: 0,
  failedLocal: 0,
  grouped: 0,
});
const COUNT_FIELD: Record<string, keyof ICounts> = {
  exact: 'exact',
  within1Pct: 'within1Pct',
  different: 'different',
  'missing-local': 'missingLocal',
  'missing-reference': 'missingReference',
  'nonfinite-local': 'nonfiniteLocal',
  'failed-local': 'failedLocal',
};

type NumericComparison = Omit<IWeightEntry, 'key' | 'status'> & {
  status: CompareStatus;
};

export function compareWeight(
  java: number | undefined,
  ours: number | undefined,
  localGap: CompareStatus = 'missing-local',
): NumericComparison {
  return compareVerifierNumber(java, ours, 'raw', localGap);
}

/**
 * Compare raw pinned-Java verifier numbers prior to any local capacity decision.
 * MegaMek 48fcb2f64a1b: RoundWeight.java:84-88, TestEntity.java:993-1003,2069-2078.
 * Never quantize native verifier totals or quantities to 0.01 t hundredths.
 */
export function compareVerifierNumber(
  java: number | undefined,
  ours: number | undefined,
  _unit: 'raw' = 'raw',
  localGap: CompareStatus = 'missing-local',
): NumericComparison {
  const none = (status: CompareStatus) => ({
    java: java ?? null,
    ours: null,
    delta: null,
    relPct: null,
    status,
  });
  if (java === undefined || !Number.isFinite(java))
    return none('missing-reference');
  if (ours === undefined) return none(localGap);
  if (!Number.isFinite(ours)) return none('nonfinite-local');

  const delta = ours - java;
  if (!Number.isFinite(delta)) return none('nonfinite-local');
  const relPct = java === 0 ? null : (delta * 100) / Math.abs(java);
  const exact =
    Math.abs(delta) <=
    Math.max(WEIGHT_ABS_TOLERANCE, WEIGHT_REL_TOLERANCE * Math.abs(java));
  const status = exact
    ? 'exact'
    : withinOnePercentOfReference(delta, java)
      ? 'within1Pct'
      : 'different';
  return { java, ours, delta, relPct, status };
}

/**
 * Compare public combat-vehicle handler `calculateWeight(unit)` against raw
 * source mass at the handler's allocation precision (`ton-hundredths` for
 * Tank/VTOL via `assessUnitWeight`, MegaMek `48fcb2f64a1b` `RoundWeight.java:92-96`,
 * `TestEntity.java:993-1033,2069-2078`). Never applies the 1% verifier band.
 */
export function compareHandlerWeight(
  sourceExact: number | undefined,
  handlerMass: number | undefined,
  context: {
    readonly tonnage: number;
    readonly unitType: UnitType.VEHICLE | UnitType.VTOL;
  },
  handlerError?: string,
): IHandlerWeightComparison {
  const precision: MassPrecision = usesKilogramStandard(context.tonnage, {
    unitType: context.unitType,
  })
    ? 'kilogram'
    : 'ton-hundredths';
  const validSourceExact =
    sourceExact !== undefined && Number.isFinite(sourceExact)
      ? sourceExact
      : null;
  const allocated =
    validSourceExact === null
      ? Number.NaN
      : assessUnitWeight(validSourceExact, context.tonnage, {
          unitType: context.unitType,
        }).allocated;
  const expected = Number.isFinite(allocated) ? allocated : null;

  if (handlerError !== undefined) {
    return {
      ours: null,
      expected,
      sourceExact: validSourceExact,
      delta: null,
      sourceDelta: null,
      precision,
      status: 'failed-local',
      error: handlerError,
    };
  }
  if (handlerMass === undefined || !Number.isFinite(handlerMass)) {
    return {
      ours: null,
      expected,
      sourceExact: validSourceExact,
      delta: null,
      sourceDelta: null,
      precision,
      status: 'nonfinite-local',
      error: `handler.calculateWeight returned nonfinite mass: ${String(handlerMass)}`,
    };
  }
  if (validSourceExact === null || expected === null) {
    return {
      ours: handlerMass,
      expected,
      sourceExact: validSourceExact,
      delta: null,
      sourceDelta: null,
      precision,
      status: 'different',
      error: `Native source weight breakdown unavailable while handler.calculateWeight returned ${handlerMass} t`,
    };
  }

  const delta = handlerMass - expected;
  const sourceDelta = handlerMass - validSourceExact;
  if (!Number.isFinite(delta) || !Number.isFinite(sourceDelta)) {
    return {
      ours: null,
      expected,
      sourceExact: validSourceExact,
      delta: null,
      sourceDelta: null,
      precision,
      status: 'nonfinite-local',
    };
  }
  const exact =
    Math.abs(delta) <=
    Math.max(WEIGHT_ABS_TOLERANCE, WEIGHT_REL_TOLERANCE * Math.abs(expected));
  return {
    ours: handlerMass,
    expected,
    sourceExact: validSourceExact,
    delta,
    sourceDelta,
    precision,
    status: exact ? 'exact' : 'different',
  };
}

function verifyHandlerWeight(
  measured: IHandlerWeightComparison,
): IHandlerWeightComparison {
  if (measured.status === 'failed-local') return measured;
  if (measured.ours === null || !Number.isFinite(measured.ours)) {
    return {
      ...measured,
      ours: null,
      delta: null,
      sourceDelta: null,
      status: 'nonfinite-local',
    };
  }
  if (measured.sourceExact === null || !Number.isFinite(measured.sourceExact)) {
    return {
      ...measured,
      delta: null,
      sourceDelta: null,
      status: 'different',
    };
  }
  const expected = isValidWeight(measured.sourceExact)
    ? roundTonnage(measured.sourceExact, measured.precision)
    : Number.NaN;
  if (!Number.isFinite(expected)) {
    return {
      ...measured,
      expected: null,
      delta: null,
      sourceDelta: null,
      status: 'different',
    };
  }
  const delta = measured.ours - expected;
  const sourceDelta = measured.ours - measured.sourceExact;
  if (!Number.isFinite(delta) || !Number.isFinite(sourceDelta)) {
    return {
      ...measured,
      expected,
      delta: null,
      sourceDelta: null,
      status: 'nonfinite-local',
    };
  }
  const exact =
    Math.abs(delta) <=
    Math.max(WEIGHT_ABS_TOLERANCE, WEIGHT_REL_TOLERANCE * Math.abs(expected));
  return {
    ...measured,
    expected,
    delta,
    sourceDelta,
    status: exact ? 'exact' : 'different',
  };
}

// BattleArmor keys carry the trooper index; coverage is by component.
const component = (key: string) => key.replace(/^trooper\.\d+\./, 'trooper.*.');
const has = (object: object, key: string) =>
  Object.prototype.hasOwnProperty.call(object, key);

const resolveWeightRowStatus = (
  failed: boolean,
  fact: LocalWeightFact | undefined,
  verdicts: readonly string[],
  handlerWeight: IHandlerWeightComparison | null,
): string =>
  failed
    ? 'failed-local'
    : !fact || (!('failure' in fact) && fact.unavailable !== undefined)
      ? 'missing-local'
      : handlerWeight?.status === 'failed-local'
        ? 'failed-local'
        : verdicts.includes('different')
          ? 'different'
          : verdicts.every(
                (verdict) =>
                  ['exact', 'within1Pct'].includes(verdict) ||
                  verdict.startsWith('grouped:'),
              )
            ? 'matched'
            : 'incomplete';

export function buildWeightReport(
  computed: readonly IComputedRow[],
  rawReferences: readonly unknown[],
  families: readonly string[] = FAMILIES,
  rawExtra: readonly unknown[] = [],
): IWeightReport {
  const references = rawReferences.map((value) => WeightReference.parse(value));
  const coverage = buildDeltaReport(computed, references, families);
  const ours = new Map(computed.map((row) => [row.path, row]));
  const refs = new Map(references.map((row) => [row.path, row]));
  const errors = coverage.errors.filter((error) =>
    /^(duplicate|unexpected-family|missing-family|coverage):/.test(error),
  );

  // The optional second reference input (W2 infantry additive maps).
  const extra = new Map<string, z.infer<typeof ExtraRow>>();
  const duplicated = new Set<string>();
  rawExtra.forEach((raw, index) => {
    const parsed = ExtraRow.safeParse(raw);
    const label = parsed.success
      ? parsed.data.path
      : typeof (raw as { path?: unknown } | null)?.path === 'string'
        ? (raw as { path: string }).path
        : `#${index}`;
    if (!parsed.success || !parsed.data.construction.reconstruction.ok) {
      errors.push(`extra-rejected: ${label}`);
      return;
    }
    const row = parsed.data;
    const ref = refs.get(row.path);
    if (extra.has(row.path)) {
      duplicated.add(row.path);
      errors.push(`extra-duplicate: ${row.path}`);
    } else if (!ref) errors.push(`extra-unknown: ${row.path}`);
    else if (ref.sha256 !== row.sha256)
      errors.push(`extra-hash-mismatch: ${row.path}`);
    else if (ref.construction?.weightTerms)
      errors.push(`extra-overlap: ${row.path}`);
    else if (!Object.keys(row.construction.weightTerms).length)
      errors.push(`extra-rejected: ${row.path}`);
    else extra.set(row.path, row);
  });
  for (const path of duplicated) extra.delete(path);

  const rows = coverage.rows.map((row) => {
    const construction = refs.get(row.path)?.construction;
    const added = extra.get(row.path);
    const primary = construction?.weightTerms !== undefined;
    const javaTerms =
      construction?.weightTerms ?? added?.construction.weightTerms;
    const javaTotal = primary
      ? construction?.weightTotal
      : added?.construction.weightTotal;
    const fact = ours.get(row.path)?.constructionWeights;
    const base = {
      path: row.path,
      sha256: row.sha256,
      sourceSha256: row.sourceSha256,
      family: row.family,
      joined: row.joined,
      referenceSource: javaTerms ? (primary ? 'primary' : 'extra') : null,
      unavailable:
        fact && !('failure' in fact) ? (fact.unavailable ?? null) : null,
      terms: [] as IWeightEntry[],
      groups: [] as IGroupEntry[],
      total: null as IWeightEntry | null,
      handlerWeight: null as IHandlerWeightComparison | null,
      localOnly: [] as string[],
      local: fact ?? null,
      reason: ours.get(row.path)?.reason ?? null,
    };
    if (!row.joined) return { ...base, status: 'unjoined' };
    if (!javaTerms)
      return {
        ...base,
        status:
          construction?.weightTermsStatus?.status === 'unsupported'
            ? 'reference-unsupported'
            : 'missing-reference',
      };
    const failed = fact && 'failure' in fact;
    const terms = !fact || failed ? undefined : fact.terms;
    const gap: CompareStatus = failed ? 'failed-local' : 'missing-local';
    const groups: IGroupEntry[] = [];
    const grouped = new Map<string, string>();
    if (fact && !failed)
      for (const [name, group] of Object.entries(fact.groups ?? {})) {
        const members = group.members.filter((member) =>
          has(javaTerms, member),
        );
        if (!members.length) continue;
        members.forEach((member) => grouped.set(member, name));
        groups.push({
          name,
          members,
          ...compareVerifierNumber(
            members.reduce((sum, member) => sum + javaTerms[member], 0),
            group.ours,
          ),
        });
      }
    const entries: IWeightEntry[] = Object.entries(javaTerms).map(
      ([key, java]) => {
        const name = grouped.get(key);
        if (name)
          return {
            key,
            java,
            ours: null,
            delta: null,
            relPct: null,
            status: `grouped:${name}` as const,
          };
        const alias = key === ALLOCATED_ARMOR && !!terms && !has(terms, key);
        const value = terms?.[alias ? ARMOR : key];
        return { key, ...compareVerifierNumber(java, value, 'raw', gap) };
      },
    );
    const total: IWeightEntry = {
      key: 'weightTotal',
      ...compareWeight(
        javaTotal,
        fact && !failed ? fact.total : undefined,
        gap,
      ),
    };
    const aliasUsed = has(javaTerms, ALLOCATED_ARMOR) && !has(javaTerms, ARMOR);
    const localOnly = Object.keys(terms ?? {})
      .filter(
        (key) =>
          !has(javaTerms, key) &&
          !grouped.has(key) &&
          !(aliasUsed && key === ARMOR),
      )
      .sort();
    const handlerWeight =
      fact && !failed && fact.handlerWeight
        ? verifyHandlerWeight(fact.handlerWeight)
        : null;
    const verdicts = [
      ...entries.map((entry) => entry.status),
      ...groups.map((entry) => entry.status),
      total.status,
      ...(handlerWeight ? [handlerWeight.status] : []),
    ];
    const status = resolveWeightRowStatus(
      Boolean(failed),
      fact,
      verdicts,
      handlerWeight,
    );
    return {
      ...base,
      terms: entries,
      groups,
      total,
      handlerWeight,
      localOnly,
      status,
    };
  });

  const byComponent: Record<string, Record<string, IComponent>> = {};
  const byFamily = Object.fromEntries(
    [...families].sort().map((family) => {
      const group = rows.filter((row) => row.family === family);
      const count = (status: string) =>
        group.filter((row) => row.status === status).length;
      const termCounts = noCounts();
      const components = (byComponent[family] = {});
      const tally = (name: string, status: string, entry?: IWeightEntry) => {
        const bucket = ((components as Record<string, IComponent>)[name] ??= {
          ...noCounts(),
          maxAbsDelta: 0,
          maxRelPct: 0,
        });
        for (const target of [termCounts, bucket]) {
          if (status.startsWith('grouped:')) target.grouped++;
          else if (COUNT_FIELD[status]) {
            target[COUNT_FIELD[status]]++;
            if (['exact', 'within1Pct', 'different'].includes(status))
              target.compared++;
          }
        }
        if (entry?.delta != null)
          bucket.maxAbsDelta = Math.max(
            bucket.maxAbsDelta,
            Math.abs(entry.delta),
          );
        if (entry?.relPct != null)
          bucket.maxRelPct = Math.max(bucket.maxRelPct, Math.abs(entry.relPct));
      };
      for (const row of group) {
        for (const entry of row.terms)
          tally(component(entry.key), entry.status, entry);
        for (const entry of row.groups)
          tally(entry.name, entry.status, entry as never);
        if (row.total) tally('weightTotal', row.total.status, row.total);
      }
      return [
        family,
        {
          rows: coverage.byFamily[family].rows,
          joined: group.filter((row) => row.joined).length,
          nativeMaps: group.filter((row) => row.referenceSource === 'primary')
            .length,
          extraMaps: group.filter((row) => row.referenceSource === 'extra')
            .length,
          referenceUnsupported: count('reference-unsupported'),
          missingReference: count('missing-reference'),
          unjoined: count('unjoined'),
          matched: count('matched'),
          different: count('different'),
          incomplete: count('incomplete'),
          missingLocal: count('missing-local'),
          failedLocal: count('failed-local'),
          terms: termCounts,
        },
      ] as const;
    }),
  );
  for (const row of rows)
    if (row.status !== 'matched') errors.push(`${row.status}: ${row.path}`);
  const pendingInputs = Object.entries(byFamily)
    .filter(([, family]) => family.referenceUnsupported > 0)
    .map(([family, counts]) => ({
      input: '--weight-terms-extra',
      family,
      rows: counts.referenceUnsupported,
      reason:
        'The Java additive weight map is unsupported for these rows; they fail until the additive export (W2) is supplied.',
    }));
  return {
    scope: 'construction-weight-terms' as const,
    ok: errors.length === 0,
    tolerance: {
      absolute: WEIGHT_ABS_TOLERANCE,
      relative: WEIGHT_REL_TOLERANCE,
      relativeLimit: WEIGHT_REL_LIMIT,
      rule: 'compare raw verifier terms, groups and totals using the absolute/relative tolerance, requiring exact agreement or strictly less than 1% of the reference',
    },
    omittedComparisons: ['verifierQuantities', 'settings'],
    extraInput: { rows: rawExtra.length, accepted: extra.size },
    pendingInputs,
    errors: errors.sort(),
    byFamily,
    byComponent,
    rows,
  };
}

// ---------------------------------------------------------------------------
// Local capture. Uses only construction owners that already exist on main and
// never invents a term: whatever a family cannot produce stays absent, so the
// comparator reports it as missing-local.
// ---------------------------------------------------------------------------

// MegaMek 48fcb2f64, TestEntity.java:1011-1033. Each family supplies
// measured quantities under its own public names. Preserve a missing input
// as a gap and a non-finite observation as an invalid reading.
const MOUNT_FIELDS = {
  getWeightMiscEquip: 'miscEquipment',
  getWeightWeapon: 'weapons',
  getWeightAmmo: 'ammo',
  getWeightPowerAmp: 'powerAmplifiers',
  getWeightCarryingSpace: 'carryingSpace',
  getArmoredComponentWeight: 'armoredComponents',
} as const;

function mountedTerms(
  weights: Partial<
    Record<(typeof MOUNT_FIELDS)[keyof typeof MOUNT_FIELDS], number | null>
  >,
): Record<string, number> {
  const terms: Record<string, number> = {};
  for (const [key, field] of Object.entries(MOUNT_FIELDS)) {
    const value = weights[field];
    if (typeof value === 'number') terms[key] = value;
  }
  return terms;
}

const MOUNT_MEMBERS = Object.keys(MOUNT_FIELDS);
// The Tank breakdown has its own power amplifier and carrying-space figures.
const TANK_MOUNT_MEMBERS = MOUNT_MEMBERS.filter(
  (key) => key !== 'getWeightPowerAmp' && key !== 'getWeightCarryingSpace',
);

/**
 * Editor projection of a converted BattleMech, in tons. Jump jets are
 * MiscType in Java and contribute to getWeightMiscEquip. Only LAM and
 * QuadVee conversion contributes to getWeightMisc. Keep the editor subtotal
 * independent of the individual verifier terms.
 */
function captureMechWeights(unit: unknown, audit: boolean): ILocalWeights {
  let stage = 'mtf-converted-unit';
  try {
    if (unit == null || typeof unit !== 'object')
      throw new Error('Converter produced no unit');
    stage = 'mtf-load';
    const state = new UnitLoaderService().mapToUnitState(
      unit as IRawSerializedUnit,
      true,
    );
    stage = 'mtf-projection';
    const calc = renderMechCalculations(state);
    const mass = calc.installedMass;
    return {
      terms: {
        getWeightEngine: calc.engineWeight,
        getWeightStructure: calc.structureWeight,
        getWeightControls: calc.cockpitWeight + calc.gyroWeight,
        getWeightHeatSinks: calc.heatSinkWeight,
        getWeightArmor: calc.armorWeight,
        getWeightMisc: calc.conversionWeight,
        ...mass?.terms,
      },
      ...(mass
        ? {
            subtotals: {
              mountedEquipment: { members: MOUNT_MEMBERS, ours: mass.mounted },
            },
            total: mass.exact,
            roundedTotal: mass.verifierRounded,
          }
        : { unresolved: ['BattleMech installed mass is unavailable'] }),
      ...(audit
        ? {
            verifierStructure: calculateVerifierStructureWeight(
              state.tonnage,
              state.internalStructureType,
              state,
            ),
          }
        : {}),
    };
  } catch (error) {
    throw new Error(`${stage}: ${String(error)}`);
  }
}

function mapCombatVehicleWeightTerms(
  weights: VehicleWeightBreakdown,
): Pick<ILocalWeights, 'terms' | 'subtotals'> {
  const terms = mountedTerms(weights);
  const put = (key: string, value: number | null | undefined) => {
    if (typeof value === 'number') terms[key] = value;
  };
  put('getWeightEngine', weights.engine);
  put('getWeightStructure', weights.structure);
  put('getWeightControls', weights.controls);
  put('getWeightHeatSinks', weights.heatSinks);
  put('getWeightArmor', weights.armor);
  // TestTank.getWeightMisc is turret + dual turret + lifting equipment.
  put(
    'getWeightMisc',
    (weights.turret ?? NaN) + (weights.secondaryTurret ?? NaN) + weights.lift,
  );
  return {
    terms,
    subtotals: {
      mountedEquipment: {
        members: TANK_MOUNT_MEMBERS,
        ours: weights.equipment ?? NaN,
      },
    },
  };
}

// Compare the production sum and verifier result independently of local capacity.
function combatVehicleWeights(weights: VehicleWeightBreakdown): ILocalWeights {
  return {
    ...mapCombatVehicleWeightTerms(weights),
    ...(weights.exact === null ? {} : { total: weights.exact }),
    ...(weights.verifierRounded == null
      ? {}
      : { roundedTotal: weights.verifierRounded }),
  };
}

function captureSupportWeights(
  unit: ISupportVehicle,
  audit: boolean,
): ILocalWeights {
  const weights = measureSupportVehicle(unit);
  // ConstructionReference.java:99-106; TestSupportVehicle.java:773-774.
  // Read public typed fields only, so changes inside the owner flow through.
  return {
    terms: {
      getWeightEngine: weights.engine,
      getWeightStructure: weights.structure,
      getWeightControls: weights.controls,
      getWeightHeatSinks: weights.heatSinks,
      getWeightArmor: weights.armor,
      getWeightMisc: weights.misc,
      ...mountedTerms(weights),
      getFuelTonnage: weights.fuel,
    },
    total: weights.exact,
    roundedTotal: weights.total,
    ...(audit ? { chargedTotal: weights.charged } : {}),
    unresolved: weights.unresolved,
  };
}

function captureCombatVehicleWeights(
  document: IBlkDocument,
  unit: IVehicle | IVTOL,
  calculateHandlerWeight: () => number,
): ILocalWeights {
  const weights = isVTOL(unit)
    ? computeNativeVTOLWeight(document, unit)
    : computeNativeTankWeight(document, unit);
  let handlerMass: number | undefined;
  let handlerError: string | undefined;
  try {
    handlerMass = calculateHandlerWeight();
  } catch (error) {
    handlerError = error instanceof Error ? error.message : String(error);
  }
  const context = { tonnage: document.tonnage, unitType: unit.unitType };
  if (!weights || weights.exact === null) {
    if (handlerError !== undefined) {
      return { terms: {}, unavailable: handlerError };
    }
    const handlerWeight = compareHandlerWeight(undefined, handlerMass, context);
    return {
      terms: {},
      unavailable:
        handlerWeight.error ??
        'Native source weight breakdown unavailable while handler.calculateWeight returned a value',
      handlerWeight,
    };
  }
  const handlerWeight = compareHandlerWeight(
    weights.exact,
    handlerMass,
    context,
    handlerError,
  );
  return {
    ...combatVehicleWeights(weights),
    handlerWeight,
  };
}

// TestProtoMek.java:135-177, TestEntity.java:1011-1033 (MegaMek 48fcb2f64).
// Keep the price of every mount as a check on the separate class totals.
function captureProtoWeights(unit: IProtoMech): ILocalWeights {
  const { core, heatSinks, mounts, mounted, exact, total, missingEquipment } =
    computeProtoWeightBreakdown(unit);
  const terms: Record<string, number> = {
    getWeightStructure: core.structure,
    getWeightControls: core.controls,
    getWeightMisc: mounted.misc,
    ...mountedTerms(mounted),
  };
  if (core.engine !== null) terms.getWeightEngine = core.engine;
  if (core.armor !== null) terms.getWeightArmor = core.armor;
  if (heatSinks !== null) terms.getWeightHeatSinks = heatSinks;
  const result: ILocalWeights = { terms, unresolved: missingEquipment };
  if (exact === null || total === null) return result;
  let mountTotal = 0;
  for (const mount of mounts) {
    if (mount.weight === null) return result;
    mountTotal += mount.weight;
  }
  return {
    ...result,
    subtotals: {
      mountedEquipment: {
        members: ['getWeightMisc', ...MOUNT_MEMBERS],
        ours: mountTotal,
      },
    },
    total: exact,
    roundedTotal: total,
  };
}

function captureBlkWeights(bytes: Buffer, audit: boolean): ILocalWeights {
  let stage = 'blk-source-parser';
  try {
    const parsed = new BlkParserService().parse(bytes.toString('utf8'));
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
    const document = parsed.data.document;
    stage = 'blk-source-weights';
    const native = measureBlkSourceMass(document);
    if (native) {
      return {
        terms: native.terms,
        total: native.weightExact,
        roundedTotal: native.weightRounded,
        ...(audit && native.weightCharged !== undefined
          ? { chargedTotal: native.weightCharged }
          : {}),
        gaps: native.termGaps,
        unresolved: native.unresolved,
        unavailable: native.unavailable,
        ...(native.family !== 'aerospace'
          ? {
              personnel: {
                weightDesign: native.weightDesign,
                armorPoints: native.armorPoints,
                ...(native.quantityGaps ? { gaps: native.quantityGaps } : {}),
              },
            }
          : {}),
      };
    }
    stage = 'blk-handler-unavailable';
    if (!areHandlersInitialized()) initializeUnitTypeHandlers();
    const handler = getUnitTypeRegistry().getHandlerForDocument(document);
    if (!handler) throw new Error(document.unitType);
    if (
      !(handler instanceof ProtoMechUnitHandler) &&
      !(handler instanceof VehicleUnitHandler) &&
      !(handler instanceof SupportVehicleUnitHandler) &&
      !(handler instanceof VTOLUnitHandler)
    )
      return {
        terms: {},
        unavailable: `${document.unitType}: no local additive construction weight`,
      };
    stage = 'blk-handler-parser';
    const unit = handler.parse(document);
    if (!unit.success) {
      if (handler instanceof VTOLUnitHandler)
        return { terms: {}, unavailable: unit.error.errors.join('; ') };
      throw new Error(JSON.stringify(unit.error));
    }
    stage = 'blk-weights';
    if (isProtoMech(unit.data.unit)) return captureProtoWeights(unit.data.unit);
    if (handler instanceof VTOLUnitHandler && isVTOL(unit.data.unit)) {
      const vtolUnit = unit.data.unit;
      return captureCombatVehicleWeights(document, vtolUnit, () =>
        handler.calculateWeight(vtolUnit),
      );
    }
    if (handler instanceof VehicleUnitHandler && isVehicle(unit.data.unit)) {
      const vehicleUnit = unit.data.unit;
      return captureCombatVehicleWeights(document, vehicleUnit, () =>
        handler.calculateWeight(vehicleUnit),
      );
    }
    if (isSupportVehicle(unit.data.unit))
      return captureSupportWeights(unit.data.unit, audit);
    throw new Error(`Unsupported combat vehicle unit: ${document.unitType}`);
  } catch (error) {
    throw new Error(`${stage}: ${String(error)}`);
  }
}

/** Local weight terms for one pinned source, or a staged failure fact. */
export function captureConstructionWeights(
  input: { path: string; unit?: unknown },
  bytes: Buffer,
  audit = false,
): LocalWeightFact {
  try {
    if (input.path.endsWith('.mtf'))
      return captureMechWeights(input.unit, audit);
    if (input.path.endsWith('.blk')) return captureBlkWeights(bytes, audit);
    throw new Error(`Unsupported source: ${input.path}`);
  } catch (error) {
    return { failure: String(error) };
  }
}
