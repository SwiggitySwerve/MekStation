/**
 * `/compare` URL contract.
 *
 * - `/compare` keeps the stock catalog comparison.
 * - `/compare?mode=design` opens the saved-design picker empty.
 * - `/compare?mode=design&base=stock:<canonicalId>[&baseFamily=<family>]`
 *   opens the picker with a stock base already chosen (see
 *   `buildStockCompareHref`); picking a design keeps that base.
 * - `/compare?design=<savedId>[&designVersion=<n>]` compares a saved library
 *   design (current or a saved version) against a base:
 *   - no `base`: the original the editor recorded (`sourceDefinition`);
 *   - `base=stock:<canonicalId>[&baseFamily=<family>]`: a stock unit;
 *   - `base=custom:<savedId>[&baseVersion=<n>]`: another saved design.
 *
 * Browser-safe and pure.
 */
import {
  isSavedDesignVersion,
  type IUnitDefinitionReference,
} from '@/types/unit/UnitDefinition';
import {
  isLookUpOnlyFamily,
  isUnitFamily,
  LOOK_UP_ONLY_REFUSAL,
  type UnitFamily,
} from '@/types/unit/UnitIndex';

import { readRecordFamily } from './recordFamily';

const DESIGN_COMPARE_PATH = '/compare';

export interface ISavedDesignRef {
  readonly id: string;
  readonly version?: number;
}

export type DesignCompareBase =
  | { readonly kind: 'lineage' }
  | {
      readonly kind: 'stock';
      readonly id: string;
      readonly family?: UnitFamily;
    }
  | { readonly kind: 'custom'; readonly id: string; readonly version?: number };

export type ResolvedDesignCompareBase = Exclude<
  DesignCompareBase,
  { kind: 'lineage' }
>;

export type CompareRoute =
  | { readonly mode: 'catalog' }
  | {
      readonly mode: 'design';
      readonly design: ISavedDesignRef | null;
      readonly base: DesignCompareBase;
    }
  | {
      readonly mode: 'invalid';
      readonly field: string;
      readonly message: string;
    };

export type CompareQuery = Readonly<
  Record<string, string | readonly string[] | undefined>
>;

type Field<T> = { ok: true; value: T } | { ok: false; message: string };

function single(query: CompareQuery, key: string): Field<string | undefined> {
  const raw = query[key];
  if (raw === undefined) return { ok: true, value: undefined };
  if (typeof raw !== 'string') {
    return { ok: false, message: `"${key}" may appear only once.` };
  }
  return { ok: true, value: raw };
}

function version(
  raw: string | undefined,
  key: string,
): Field<number | undefined> {
  if (raw === undefined) return { ok: true, value: undefined };
  const parsed = Number(raw);
  if (!/^\d+$/.test(raw) || !isSavedDesignVersion(parsed)) {
    return {
      ok: false,
      message: `"${key}" must be a saved version number (1, 2, 3...), not "${raw}".`,
    };
  }
  return { ok: true, value: parsed };
}

function invalid(field: string, message: string): CompareRoute {
  return { mode: 'invalid', field, message };
}

function parseBase(
  raw: string | undefined,
  family: string | undefined,
  baseVersion: string | undefined,
): Field<DesignCompareBase> & { field?: string } {
  if (raw === undefined) {
    if (family !== undefined) {
      return {
        ok: false,
        field: 'baseFamily',
        message: '"baseFamily" needs a stock base.',
      };
    }
    if (baseVersion !== undefined) {
      return {
        ok: false,
        field: 'baseVersion',
        message: '"baseVersion" needs a saved-design base.',
      };
    }
    return { ok: true, value: { kind: 'lineage' } };
  }
  const separator = raw.indexOf(':');
  const kind = separator < 0 ? raw : raw.slice(0, separator);
  const id = separator < 0 ? '' : raw.slice(separator + 1);
  if ((kind !== 'stock' && kind !== 'custom') || !id) {
    return {
      ok: false,
      field: 'base',
      message: `"base" must be "stock:<unit id>" or "custom:<saved design id>", not "${raw}".`,
    };
  }
  if (kind === 'stock') {
    if (baseVersion !== undefined) {
      return {
        ok: false,
        field: 'baseVersion',
        message: 'Stock units have no saved versions.',
      };
    }
    if (family === undefined) return { ok: true, value: { kind, id } };
    if (!isUnitFamily(family)) {
      return {
        ok: false,
        field: 'baseFamily',
        message: `Unknown unit family "${family}".`,
      };
    }
    if (isLookUpOnlyFamily(family)) {
      return { ok: false, field: 'baseFamily', message: LOOK_UP_ONLY_REFUSAL };
    }
    return { ok: true, value: { kind, id, family } };
  }
  if (family !== undefined) {
    return {
      ok: false,
      field: 'baseFamily',
      message: 'Saved designs take no "baseFamily".',
    };
  }
  const parsed = version(baseVersion, 'baseVersion');
  if (!parsed.ok) return { ...parsed, field: 'baseVersion' };
  return {
    ok: true,
    value:
      parsed.value === undefined
        ? { kind, id }
        : { kind, id, version: parsed.value },
  };
}

export function parseCompareRoute(query: CompareQuery): CompareRoute {
  const fields = [
    'mode',
    'design',
    'designVersion',
    'base',
    'baseFamily',
    'baseVersion',
  ] as const;
  const values: Partial<Record<(typeof fields)[number], string>> = {};
  for (const key of fields) {
    const read = single(query, key);
    if (!read.ok) return invalid(key, read.message);
    if (read.value !== undefined) values[key] = read.value;
  }
  const { mode, design, designVersion, base, baseFamily, baseVersion } = values;
  if (design === undefined) {
    const needsDesign = (key: string): CompareRoute =>
      invalid('design', `"${key}" needs a saved "design" to compare.`);
    if (mode !== 'design') {
      const extra = (
        ['designVersion', 'base', 'baseFamily', 'baseVersion'] as const
      ).find((key) => values[key] !== undefined);
      return extra ? needsDesign(extra) : { mode: 'catalog' };
    }
    if (designVersion !== undefined) return needsDesign('designVersion');
    const pending = parseBase(base, baseFamily, baseVersion);
    if (!pending.ok) return invalid(pending.field ?? 'base', pending.message);
    // Only a stock base may wait for a design to be picked.
    if (pending.value.kind === 'custom') return needsDesign('base');
    return { mode: 'design', design: null, base: pending.value };
  }
  if (!design) return invalid('design', '"design" must name a saved design.');
  const parsedVersion = version(designVersion, 'designVersion');
  if (!parsedVersion.ok) return invalid('designVersion', parsedVersion.message);
  const parsedBase = parseBase(base, baseFamily, baseVersion);
  if (!parsedBase.ok)
    return invalid(parsedBase.field ?? 'base', parsedBase.message);
  return {
    mode: 'design',
    design:
      parsedVersion.value === undefined
        ? { id: design }
        : { id: design, version: parsedVersion.value },
    base: parsedBase.value,
  };
}

function compareHref(params: URLSearchParams): string {
  return `${DESIGN_COMPARE_PATH}?${params.toString().replace(/\+/g, '%20')}`;
}

/** The one serializer of `base`, `baseFamily` and `baseVersion`. */
function setBaseParams(params: URLSearchParams, base: DesignCompareBase): void {
  if (base.kind === 'stock') {
    params.set('base', `stock:${base.id}`);
    if (base.family !== undefined && base.family !== 'battlemechs') {
      params.set('baseFamily', base.family);
    }
  } else if (base.kind === 'custom') {
    params.set('base', `custom:${base.id}`);
    if (base.version !== undefined) {
      params.set('baseVersion', String(base.version));
    }
  }
}

export function buildDesignCompareHref(
  design: ISavedDesignRef,
  base: DesignCompareBase = { kind: 'lineage' },
): string {
  const params = new URLSearchParams({ design: design.id });
  if (design.version !== undefined) {
    params.set('designVersion', String(design.version));
  }
  setBaseParams(params, base);
  return compareHref(params);
}

/**
 * Saved-design mode with this stock unit already chosen as the base, for
 * links from a stock unit's page. The family travels with the id (BattleMechs
 * stays implicit because it is the catalog default), so picking a saved
 * design compares against exactly this unit.
 */
export function buildStockCompareHref(id: string, family: UnitFamily): string {
  const params = new URLSearchParams({ mode: 'design' });
  setBaseParams(params, { kind: 'stock', id, family });
  return compareHref(params);
}

export type DesignLineage =
  | { readonly status: 'known'; readonly base: ResolvedDesignCompareBase }
  | { readonly status: 'absent' }
  | { readonly status: 'unreadable' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The original a saved design records in `sourceDefinition`, by its exact
 * recorded id. Never guesses from chassis or model names: without a readable
 * record there is no base. A canonical original recorded without a family
 * (`{ source: 'canonical', id }`) is read in the saved document's family.
 */
export function resolveDesignLineage(
  designId: string,
  parsedData: Readonly<Record<string, unknown>>,
): DesignLineage {
  const raw = parsedData.sourceDefinition;
  if (raw === undefined || raw === null) return { status: 'absent' };
  if (!isRecord(raw)) return { status: 'unreadable' };
  const {
    source,
    id,
    family,
    version: recordedVersion,
  } = raw as Partial<Record<keyof IUnitDefinitionReference, unknown>>;
  if (typeof id !== 'string' || !id) return { status: 'unreadable' };
  if (family !== undefined && !isUnitFamily(family)) {
    return { status: 'unreadable' };
  }
  if (source === 'canonical') {
    if (family !== undefined) {
      return { status: 'known', base: { kind: 'stock', id, family } };
    }
    // An editor opens and saves within one family, so an original recorded
    // without one is in the saved design's own family. Stock ids repeat
    // across families, so a family the document does not state consistently
    // is not guessed at.
    const saved = readRecordFamily(parsedData);
    if (saved.status === 'invalid') return { status: 'unreadable' };
    return {
      status: 'known',
      base:
        saved.status === 'known'
          ? { kind: 'stock', id, family: saved.family }
          : { kind: 'stock', id },
    };
  }
  if (source !== 'custom') return { status: 'unreadable' };
  if (recordedVersion !== undefined && !isSavedDesignVersion(recordedVersion)) {
    return { status: 'unreadable' };
  }
  if (id === designId) return { status: 'absent' };
  return {
    status: 'known',
    base:
      recordedVersion === undefined
        ? { kind: 'custom', id }
        : { kind: 'custom', id, version: recordedVersion },
  };
}
