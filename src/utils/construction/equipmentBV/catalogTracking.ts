/** @spec openspec/specs/unit-services/spec.md */
import type { EquipmentCatalogEntry } from './types';

function freezeReadonlyEntryField(
  prop: string | symbol,
  value: unknown,
): unknown {
  if (
    (prop === 'special' || prop === 'allowedUnitTypes') &&
    Array.isArray(value)
  ) {
    return Object.freeze([...value]);
  }
  if (prop === 'ranges' && typeof value === 'object' && value !== null) {
    return Object.freeze({ ...(value as Record<string, unknown>) });
  }
  return value;
}

/**
 * Shallow-clone an equipment entry so caller-provided objects are never mutated
 * or frozen, while freezing copies of the interface's explicitly readonly
 * nested fields (`special`, `allowedUnitTypes`, `ranges`).
 */
export function cloneEntryWithFrozenReadonlyFields(
  entry: EquipmentCatalogEntry,
): EquipmentCatalogEntry {
  const copy: EquipmentCatalogEntry = { ...entry };
  if (copy.special !== undefined) {
    copy.special = Object.freeze([...copy.special]);
  }
  if (copy.allowedUnitTypes !== undefined) {
    copy.allowedUnitTypes = Object.freeze([...copy.allowedUnitTypes]);
  }
  if (copy.ranges !== undefined) {
    copy.ranges = Object.freeze({ ...copy.ranges });
  }
  return copy;
}

function createWriteTrackingHandler<T extends object>(
  onMutate: () => void,
  normalizeValue?: (prop: string | symbol, value: unknown) => unknown,
): ProxyHandler<T> {
  return {
    set(obj, prop, value) {
      const next = normalizeValue ? normalizeValue(prop, value) : value;
      const had = Reflect.has(obj, prop);
      const prev = Reflect.get(obj, prop, obj);
      const ok = Reflect.set(obj, prop, next, obj);
      if (ok && (!had || !Object.is(prev, next))) {
        onMutate();
      }
      return ok;
    },
    deleteProperty(obj, prop) {
      const had = Reflect.has(obj, prop);
      const ok = Reflect.deleteProperty(obj, prop);
      if (ok && had) {
        onMutate();
      }
      return ok;
    },
    defineProperty(obj, prop, descriptor) {
      const nextDescriptor =
        normalizeValue && 'value' in descriptor
          ? { ...descriptor, value: normalizeValue(prop, descriptor.value) }
          : descriptor;
      const ok = Reflect.defineProperty(obj, prop, nextDescriptor);
      if (ok) {
        onMutate();
      }
      return ok;
    },
  };
}

/**
 * Mutable equipment/ammunition catalog Map that observes Map mutations
 * (`.set`, `.delete`, `.clear`) and in-place writes to stored entry objects,
 * maintaining both a per-instance `revision` (for `createCatalogIndex`) and
 * notifying the single global dependency revision owner once activated.
 */
export class TrackedEquipmentCatalog extends Map<
  string,
  EquipmentCatalogEntry
> {
  private version = 0;
  private active = false;
  private readonly entryProxyHandler: ProxyHandler<EquipmentCatalogEntry>;

  constructor(private readonly onDependencyMutate: () => void) {
    super();
    this.entryProxyHandler = createWriteTrackingHandler<EquipmentCatalogEntry>(
      () => this.notifyMutated(),
      freezeReadonlyEntryField,
    );
  }

  get revision(): number {
    return this.version;
  }

  activate(): void {
    this.active = true;
  }

  deactivate(): void {
    this.active = false;
  }

  private notifyMutated(): void {
    this.version += 1;
    if (this.active) {
      this.onDependencyMutate();
    }
  }

  /** Internal cold-load helper for freshly constructed entries with frozen readonly fields. */
  setLoaded(key: string, entry: EquipmentCatalogEntry): void {
    super.set(key, new Proxy(entry, this.entryProxyHandler));
    this.version += 1;
  }

  override set(key: string, entry: EquipmentCatalogEntry): this {
    const cloned = cloneEntryWithFrozenReadonlyFields(entry);
    super.set(key, new Proxy(cloned, this.entryProxyHandler));
    this.notifyMutated();
    return this;
  }

  override delete(key: string): boolean {
    if (!super.delete(key)) return false;
    this.notifyMutated();
    return true;
  }

  override clear(): void {
    if (this.size > 0) {
      this.notifyMutated();
    }
    super.clear();
  }
}

/** Mutable lowercase alias Map that notifies the dependency revision owner on mutations. */
export class TrackedLowerMappings extends Map<string, string> {
  private active = false;

  constructor(
    entries: Iterable<readonly [string, string]>,
    private readonly onDependencyMutate: () => void,
  ) {
    super();
    for (const [key, value] of entries) {
      super.set(key, value);
    }
  }

  activate(): void {
    this.active = true;
  }

  deactivate(): void {
    this.active = false;
  }

  override set(key: string, value: string): this {
    const had = this.has(key);
    const prev = this.get(key);
    super.set(key, value);
    if (this.active && (!had || !Object.is(prev, value))) {
      this.onDependencyMutate();
    }
    return this;
  }

  override delete(key: string): boolean {
    if (!super.delete(key)) return false;
    if (this.active) {
      this.onDependencyMutate();
    }
    return true;
  }

  override clear(): void {
    const hadEntries = this.size > 0;
    super.clear();
    if (this.active && hadEntries) {
      this.onDependencyMutate();
    }
  }
}

export interface ITrackedNameMappingsHandle {
  readonly mappings: Record<string, string>;
  deactivate(): void;
}

export function createTrackedNameMappings(
  target: Record<string, string>,
  onMutate: () => void,
): ITrackedNameMappingsHandle {
  let active = true;
  const mappings = new Proxy(
    target,
    createWriteTrackingHandler<Record<string, string>>(() => {
      if (active) {
        onMutate();
      }
    }),
  );
  return {
    mappings,
    deactivate(): void {
      active = false;
    },
  };
}

/** Match the last alias in insertion order when spellings differ by case. */
export function* lowerMappingEntries(
  mappings: Record<string, string>,
): IterableIterator<[string, string]> {
  for (const [key, value] of Object.entries(mappings)) {
    yield [key.toLowerCase(), value];
  }
}
