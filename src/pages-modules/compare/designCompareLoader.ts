/**
 * Loads a saved design and its base for `/compare?design=...`.
 *
 * `loadStockBasePreview` loads a chosen stock base on its own, so the page can
 * name it before any saved design is picked.
 *
 * Uses the existing routes only: `GET /api/units/custom/:id`,
 * `GET /api/units/custom/:id/versions/:version` and `GET /api/units?id=`.
 * Every failure becomes a typed state the page can explain.
 *
 * @spec openspec/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { matchesCustomRevision } from '@/services/units/customCombatRevision';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { logger } from '@/utils/logger';

import {
  resolveDesignLineage,
  type DesignCompareBase,
  type DesignLineage,
  type ISavedDesignRef,
  type ResolvedDesignCompareBase,
} from './designCompareRoute';
import {
  diffDesigns,
  toComparableDesign,
  type IDesignDiff,
} from './designDiff';
import { recordFamily } from './recordFamily';

export interface IFetchReply {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export type CompareFetch = (url: string) => Promise<IFetchReply>;

export type CompareLoadErrorKind =
  | 'not-found'
  | 'version-missing'
  | 'unsupported'
  | 'failed';

export interface ILoadedDesign {
  readonly label: string;
  readonly href: string;
  readonly raw: Readonly<Record<string, unknown>>;
  /** Saved designs only. */
  readonly version?: number;
  readonly currentVersion?: number;
  readonly isCurrent?: boolean;
}

export interface ILoadedBase extends ILoadedDesign {
  readonly ref: ResolvedDesignCompareBase;
  /** `lineage` when the design recorded it; `chosen` when the URL named it. */
  readonly source: 'lineage' | 'chosen';
}

export type DesignComparisonResult =
  | {
      readonly status: 'ready';
      readonly design: ILoadedDesign;
      readonly base: ILoadedBase;
      readonly lineage: DesignLineage;
      readonly diff: IDesignDiff;
    }
  | {
      readonly status: 'needs-base';
      readonly reason: 'absent' | 'unreadable';
      readonly design: ILoadedDesign;
    }
  | {
      readonly status: 'error';
      readonly side: 'design' | 'base';
      readonly kind: CompareLoadErrorKind;
      readonly message: string;
    };

export type StockBaseRef = Extract<
  ResolvedDesignCompareBase,
  { kind: 'stock' }
>;

export type StockBasePreview =
  | {
      readonly status: 'ready';
      readonly base: Omit<ILoadedBase, 'source'>;
    }
  | {
      readonly status: 'error';
      readonly kind: CompareLoadErrorKind;
      readonly message: string;
    };

type Loaded<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly kind: CompareLoadErrorKind;
      readonly message: string;
    };

type Dict = Readonly<Record<string, unknown>>;

function asDict(value: unknown): Dict | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Dict)
    : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function designName(raw: Dict, fallback?: Dict): string | undefined {
  const chassis = text(raw.chassis) ?? text(fallback?.chassis);
  const model = text(raw.model) ?? text(raw.variant) ?? text(fallback?.variant);
  const name = [chassis, model].filter(Boolean).join(' ');
  return name || text(raw.name);
}

async function getJson(
  fetchImpl: CompareFetch,
  url: string,
): Promise<{ status: number; ok: boolean; body: Dict | undefined }> {
  const reply = await fetchImpl(url);
  let body: Dict | undefined;
  try {
    body = asDict(await reply.json());
  } catch {
    body = undefined;
  }
  return { status: reply.status, ok: reply.ok, body };
}

function failed(error: unknown, what: string): Loaded<never> {
  logger.error(`Failed to load ${what}:`, error);
  return { ok: false, kind: 'failed', message: `Could not load ${what}.` };
}

function savedHref(id: string): string {
  return `/units/${encodeURIComponent(id)}`;
}

async function loadSaved(
  ref: ISavedDesignRef,
  fetchImpl: CompareFetch,
  role: string,
): Promise<Loaded<ILoadedDesign>> {
  const base = `/api/units/custom/${encodeURIComponent(ref.id)}`;
  try {
    const current = await getJson(fetchImpl, base);
    if (current.status === 404) {
      return {
        ok: false,
        kind: 'not-found',
        message: `No saved design "${ref.id}" is in your library.`,
      };
    }
    if (!current.ok || !current.body) {
      return failed(text(current.body?.error) ?? current.status, `the ${role}`);
    }
    const currentData = asDict(current.body.parsedData);
    if (!currentData) {
      return {
        ok: false,
        kind: 'unsupported',
        message: `The saved ${role} "${ref.id}" has no readable design data.`,
      };
    }
    // The row owns identity. Older documents can still contain an editor tab id.
    const currentVersion = current.body.currentVersion;
    if (current.body.id !== ref.id || !isSavedDesignVersion(currentVersion)) {
      return failed(
        'The library returned an unexpected design or version.',
        `the ${role}`,
      );
    }
    const currentLabel = designName(currentData, current.body) ?? ref.id;
    if (ref.version === undefined || ref.version === currentVersion) {
      return {
        ok: true,
        value: {
          label: currentLabel,
          href: savedHref(ref.id),
          raw: currentData,
          version: currentVersion,
          currentVersion,
          isCurrent: true,
        },
      };
    }
    const versioned = await getJson(
      fetchImpl,
      `${base}/versions/${ref.version}`,
    );
    if (versioned.status === 404) {
      return {
        ok: false,
        kind: 'version-missing',
        message: `Saved design "${currentLabel}" has no version ${ref.version}. The latest is version ${currentVersion}.`,
      };
    }
    const versionData = asDict(versioned.body?.parsedData);
    const unitId = versioned.body?.unitId;
    const version = versioned.body?.version;
    if (
      !versioned.ok ||
      !versionData ||
      typeof unitId !== 'string' ||
      typeof version !== 'number' ||
      !matchesCustomRevision({ unitId, version }, ref.id, ref.version)
    ) {
      return failed(
        text(versioned.body?.error) ?? versioned.status,
        `version ${ref.version} of "${currentLabel}"`,
      );
    }
    return {
      ok: true,
      value: {
        label: designName(versionData, current.body) ?? currentLabel,
        href: savedHref(ref.id),
        raw: versionData,
        version: ref.version,
        currentVersion,
        isCurrent: false,
      },
    };
  } catch (error) {
    return failed(error, `the ${role}`);
  }
}

async function loadStock(
  ref: StockBaseRef,
  fetchImpl: CompareFetch,
  fromLineage: boolean,
): Promise<Loaded<Omit<ILoadedBase, 'source'>>> {
  const params = new URLSearchParams({ id: ref.id });
  if (ref.family !== undefined) params.set('family', ref.family);
  const url = `/api/units?${params.toString().replace(/\+/g, '%20')}`;
  try {
    const reply = await getJson(fetchImpl, url);
    if (reply.status === 404) {
      return {
        ok: false,
        kind: 'not-found',
        message: fromLineage
          ? `The recorded original "${ref.id}" is not in the stock catalog.`
          : `Stock unit "${ref.id}" is not in the catalog.`,
      };
    }
    if (reply.status === 400) {
      return {
        ok: false,
        kind: 'unsupported',
        message:
          text(reply.body?.error) ?? 'The stock catalog rejected this unit.',
      };
    }
    const data = asDict(reply.body?.data);
    if (!reply.ok || reply.body?.success !== true || !data) {
      return failed(
        text(reply.body?.error) ?? reply.status,
        `stock unit "${ref.id}"`,
      );
    }
    const requested = parseUnitReference(ref.id, ref.family);
    if (
      data.id !== requested.id ||
      recordFamily(data) !== (requested.family ?? 'battlemechs')
    ) {
      return failed(
        'The catalog returned a different stock unit.',
        `stock unit "${ref.id}"`,
      );
    }
    const family =
      ref.family !== undefined && ref.family !== 'battlemechs'
        ? `?family=${encodeURIComponent(ref.family)}`
        : '';
    return {
      ok: true,
      value: {
        ref,
        label: designName(data) ?? ref.id,
        href: `/compendium/units/${encodeURIComponent(ref.id)}${family}`,
        raw: data,
      },
    };
  } catch (error) {
    return failed(error, `stock unit "${ref.id}"`);
  }
}

async function loadBase(
  ref: ResolvedDesignCompareBase,
  fetchImpl: CompareFetch,
  fromLineage: boolean,
): Promise<Loaded<Omit<ILoadedBase, 'source'>>> {
  if (ref.kind === 'stock') return loadStock(ref, fetchImpl, fromLineage);
  const loaded = await loadSaved(ref, fetchImpl, 'base design');
  return loaded.ok ? { ok: true, value: { ...loaded.value, ref } } : loaded;
}

export async function loadStockBasePreview(
  ref: StockBaseRef,
  fetchImpl: CompareFetch = (url) => fetch(url),
): Promise<StockBasePreview> {
  const loaded = await loadStock(ref, fetchImpl, false);
  return loaded.ok
    ? { status: 'ready', base: loaded.value }
    : { status: 'error', kind: loaded.kind, message: loaded.message };
}

/**
 * Ready the catalog the diff reads. `EquipmentRegistry` owns readiness, and a
 * cold page load reaches here before anything else has made it ready; reading
 * a side the way the editor does needs it (see `designEditorProjection`).
 */
async function warmEquipmentCatalog(): Promise<void> {
  try {
    const registry = getEquipmentRegistry();
    const outcome = await registry.initialize();
    if (outcome !== 'ready') {
      // Each side is then compared as recorded, and the diff says so.
      logger.warn(
        `Equipment catalog ${outcome} for comparison:`,
        registry.getError(),
      );
      return;
    }
    await getEquipmentLookupService().initialize();
  } catch (error) {
    logger.warn('Equipment catalog unavailable for comparison:', error);
  }
}

export async function loadDesignComparison(
  designRef: ISavedDesignRef,
  baseRef: DesignCompareBase,
  fetchImpl: CompareFetch = (url) => fetch(url),
): Promise<DesignComparisonResult> {
  const catalog = warmEquipmentCatalog();
  const design = await loadSaved(designRef, fetchImpl, 'saved design');
  if (!design.ok) {
    return {
      status: 'error',
      side: 'design',
      kind: design.kind,
      message: design.message,
    };
  }
  const lineage = resolveDesignLineage(designRef.id, design.value.raw);
  let resolved: ResolvedDesignCompareBase;
  if (baseRef.kind === 'lineage') {
    if (lineage.status !== 'known') {
      return {
        status: 'needs-base',
        reason: lineage.status,
        design: design.value,
      };
    }
    resolved = lineage.base;
  } else {
    resolved = baseRef;
  }
  const fromLineage = baseRef.kind === 'lineage';
  const base = await loadBase(resolved, fetchImpl, fromLineage);
  if (!base.ok) {
    return {
      status: 'error',
      side: 'base',
      kind: base.kind,
      message: base.message,
    };
  }
  await catalog;
  const loadedBase: ILoadedBase = {
    ...base.value,
    source: fromLineage ? 'lineage' : 'chosen',
  };
  return {
    status: 'ready',
    design: design.value,
    base: loadedBase,
    lineage,
    diff: diffDesigns(
      toComparableDesign(design.value.raw, design.value.label),
      toComparableDesign(loadedBase.raw, loadedBase.label),
    ),
  };
}
