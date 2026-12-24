/**
 * Equipment Registry
 *
 * Provides fast lookup for equipment by ID, name, or category.
 * Acts as a centralized cache for all loaded equipment.
 *
 * @module services/equipment/EquipmentRegistry
 */

import type {
  IAmmunition,
  AmmoCategory,
} from '@/types/equipment/AmmunitionTypes';
import type {
  IElectronics,
  ElectronicsCategory,
} from '@/types/equipment/ElectronicsTypes';
import type {
  IMiscEquipment,
  MiscEquipmentCategory,
} from '@/types/equipment/MiscEquipmentTypes';
import type {
  IWeapon,
  WeaponCategory,
} from '@/types/equipment/weapons/interfaces';

import { EquipmentType } from '@/types/enums/EquipmentType';
import { nativeIdentityId } from '@/utils/construction/equipmentBV/sourceLookupAliases';
import {
  isLegacyEquipmentId,
  preferRegistryEquipment,
  resolveRegistryId,
} from '@/utils/construction/equipmentBVCatalogData';

import {
  createSingleton,
  type SingletonFactory,
} from '../core/createSingleton';
import {
  addCommonWeaponAliases,
  addAmmunitionAliases,
  ammunitionAliasKey,
  addStaticAliasMappings,
  parseLegacyMegaMekId,
  addMiscEquipmentAliases,
} from './aliases';
import { createEquipmentLoadAbort } from './equipmentLoadAbort';
import {
  type EquipmentLoaderService,
  getEquipmentLoader,
} from './EquipmentLoaderService';

/**
 * Generic equipment type union
 */
export type AnyEquipment =
  | IWeapon
  | IAmmunition
  | IElectronics
  | IMiscEquipment;

/**
 * Equipment category union - combines top-level types with sub-categories
 */
export type EquipmentCategoryType =
  | WeaponCategory
  | AmmoCategory
  | ElectronicsCategory
  | MiscEquipmentCategory
  | EquipmentType;

/**
 * How an initialize() attempt ended.
 *
 * `interrupted` means the document was unloading and the load was cancelled
 * part-way through: nothing failed, nothing is ready, and the attempt is worth
 * repeating.
 * `failed` means one or more catalog files (or index.json) failed to load or
 * parse: the catalog is incomplete, the registry stays not-ready with an error
 * exposed via `getError()`, and the next `initialize()` will retry.
 * Callers MUST NOT treat a resolved initialize() as proof of readiness - only
 * the `ready` outcome (or isReady()) says that.
 */
export type EquipmentRegistryInitOutcome = 'ready' | 'interrupted' | 'failed';

function buildEquipmentLoadFailureError(
  errors: readonly string[],
  itemsLoaded?: number,
): Error {
  if (errors.length === 1)
    return new Error(`Can't load equipment data: ${errors[0]}`);
  if (errors.length > 1)
    return new Error(
      `Can't load equipment data (${errors.length} failures): ${errors[0]}`,
    );
  return new Error(
    itemsLoaded && itemsLoaded > 0
      ? `Can't load equipment data: catalog load was partial (${itemsLoaded} items loaded before failing)`
      : "Can't load equipment data: catalog load did not complete",
  );
}

/**
 * Equipment registry statistics
 */
export interface IRegistryStats {
  readonly totalItems: number;
  readonly weapons: number;
  readonly ammunition: number;
  readonly electronics: number;
  readonly miscellaneous: number;
  readonly byTechBase: Record<string, number>;
  readonly byRulesLevel: Record<string, number>;
}

/**
 * Equipment lookup result
 */
export interface IEquipmentLookupResult {
  readonly found: boolean;
  readonly equipment: AnyEquipment | null;
  readonly category: EquipmentCategoryType | null;
  readonly alternateIds?: string[];
}

/**
 * Equipment Registry
 *
 * Central registry for all equipment lookups with name aliasing support.
 */
export class EquipmentRegistry {
  // Name to ID mappings (for MTF name resolution)
  private nameToIdMap: Map<string, string> = new Map();

  // ID to equipment type mapping
  private idToTypeMap: Map<string, EquipmentCategoryType> = new Map();

  // findSimilar's [normalized name, id] pairs; rebuilt lazily after the map changes
  private similarIndex: [string, string][] | null = null;

  // findSimilar's answer depends only on the normalized name and the index, so
  // keep it until the index is dropped. Unresolved names repeat constantly (the
  // same structural items on every mech), and each miss scans every name.
  private similarCache = new Map<string, string[]>();

  private loader: EquipmentLoaderService;
  private isInitialized = false;
  private lastError: Error | null = null;
  private inFlightInit: Promise<EquipmentRegistryInitOutcome> | null = null;
  private listeners = new Set<() => void>();

  constructor() {
    this.loader = getEquipmentLoader();
  }

  private clearNameMappings(): void {
    this.nameToIdMap.clear();
    this.idToTypeMap.clear();
    this.similarIndex = null;
    this.similarCache.clear();
  }

  private notifyListeners(): void {
    this.listeners.forEach((listener) => listener());
  }

  private failInit(error: Error): 'failed' {
    this.isInitialized = false;
    this.clearNameMappings();
    this.lastError = error;
    // Over before anyone hears of it, so a retry from a listener loads again.
    this.inFlightInit = null;
    this.notifyListeners();
    return 'failed';
  }

  /**
   * Initialize the registry with loaded equipment.
   *
   * Single owner of equipment readiness: only a complete load marks the
   * registry ready. Partial or failed loads stay not-ready, record an error
   * for readers, and retry cleanly on the next initialize() call.
   */
  initialize = async (): Promise<EquipmentRegistryInitOutcome> => {
    if (this.isReady()) return 'ready';
    if (this.inFlightInit) return this.inFlightInit;
    const attempt = this.runInitialize().finally(() => {
      if (this.inFlightInit === attempt) this.inFlightInit = null;
    });
    this.inFlightInit = attempt;
    return attempt;
  };

  private async runInitialize(): Promise<EquipmentRegistryInitOutcome> {
    this.lastError = null;
    this.notifyListeners();

    if (!this.loader.getIsLoaded()) {
      const abort = createEquipmentLoadAbort();
      try {
        const result = await this.loader.loadOfficialEquipment(
          undefined,
          abort.signal,
        );
        if (result.interrupted) {
          this.isInitialized = false;
          this.notifyListeners();
          return 'interrupted';
        }
        if (!result.success || !this.loader.getIsLoaded()) {
          const loadErrors =
            result.errors?.length > 0
              ? result.errors
              : this.loader.getLoadErrors();
          return this.failInit(
            buildEquipmentLoadFailureError(loadErrors, result.itemsLoaded),
          );
        }
      } catch (error) {
        return this.failInit(
          error instanceof Error
            ? error
            : new Error(`Can't load equipment data: ${String(error)}`),
        );
      } finally {
        abort.dispose();
      }
    }

    this.buildNameMappings();
    this.lastError = null;
    this.isInitialized = true;
    this.notifyListeners();
    return 'ready';
  }

  /**
   * Build name-to-ID mappings for fast lookups
   */
  private buildNameMappings(): void {
    this.nameToIdMap.clear();
    this.idToTypeMap.clear();
    this.similarIndex = null;
    this.similarCache.clear();

    // Map weapons
    this.loader.getAllWeapons().forEach((weapon) => {
      this.registerEquipment(weapon.id, weapon.name, EquipmentType.WEAPON);
      if (!isLegacyEquipmentId(weapon.id)) return;
      addCommonWeaponAliases(
        weapon.id,
        weapon.name,
        weapon,
        this.nameToIdMap,
        this.normalizeName.bind(this),
      );
    });

    // Map ammunition
    this.loader.getAllAmmunition().forEach((ammo) => {
      this.registerEquipment(ammo.id, ammo.name, EquipmentType.AMMUNITION);
      if (!isLegacyEquipmentId(ammo.id)) return;
      addAmmunitionAliases(
        ammo,
        this.nameToIdMap,
        this.normalizeName.bind(this),
      );
    });

    // Map electronics
    this.loader.getAllElectronics().forEach((electronics) => {
      this.registerEquipment(
        electronics.id,
        electronics.name,
        EquipmentType.ELECTRONICS,
      );
    });

    // Map misc equipment
    this.loader.getAllMiscEquipment().forEach((equipment) => {
      this.registerEquipment(
        equipment.id,
        equipment.name,
        EquipmentType.MISCELLANEOUS,
      );
      if (!isLegacyEquipmentId(equipment.id)) return;
      addMiscEquipmentAliases(equipment, this.nameToIdMap);
    });

    // Add static alias mappings for known variants
    addStaticAliasMappings(this.nameToIdMap);
    for (const [name, id] of this.nameToIdMap)
      if (!isLegacyEquipmentId(id)) this.nameToIdMap.delete(name);
  }

  /**
   * Register an equipment item
   */
  private registerEquipment(
    id: string,
    name: string,
    category: EquipmentCategoryType,
  ): void {
    // Map by ID
    this.idToTypeMap.set(id, category);

    if (!isLegacyEquipmentId(id)) return;
    // Map by name (normalized)
    const normalizedName = this.normalizeName(name);
    this.nameToIdMap.set(normalizedName, id);

    // Also map original name
    this.nameToIdMap.set(name, id);
  }

  /**
   * Normalize a name for lookup
   */
  private normalizeName(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .trim();
  }

  /**
   * Look up equipment by ID or name
   */
  lookup = (idOrName: string): IEquipmentLookupResult => {
    const previous = this.lookupLegacy(idOrName),
      explicit = resolveRegistryId(idOrName);
    const imported = explicit ? this.loader.getById(explicit) : null;
    const equipment = preferRegistryEquipment(
      previous.equipment,
      imported ?? undefined,
      idOrName,
    );
    return equipment && equipment !== previous.equipment
      ? {
          found: true,
          equipment,
          category: this.idToTypeMap.get(equipment.id) ?? null,
        }
      : previous;
  };
  private lookupLegacy = (idOrName: string): IEquipmentLookupResult => {
    // Try direct ID lookup first
    const byId = this.loader.getById(idOrName);
    if (byId && isLegacyEquipmentId(idOrName)) {
      return {
        found: true,
        equipment: byId,
        category: this.idToTypeMap.get(idOrName) || null,
      };
    }

    const identity = nativeIdentityId(idOrName);
    if (identity && this.loader.getById(identity)) return this.lookup(identity);

    // Try name lookup
    const id = this.nameToIdMap.get(idOrName);
    if (id) {
      const equipment = this.loader.getById(id);
      if (equipment) {
        return {
          found: true,
          equipment,
          category: this.idToTypeMap.get(id) || null,
        };
      }
    }

    // Ammunition aliases share the registry normalizer and retain bin size.
    const ammoKey = ammunitionAliasKey(idOrName, this.normalizeName.bind(this));
    const normalizedId =
      (ammoKey ? this.nameToIdMap.get(ammoKey) : undefined) ??
      this.nameToIdMap.get(this.normalizeName(idOrName));
    if (normalizedId) {
      const equipment = this.loader.getById(normalizedId);
      if (equipment) {
        return {
          found: true,
          equipment,
          category: this.idToTypeMap.get(normalizedId) || null,
        };
      }
    }

    // Try legacy MegaMek ID parsing
    const legacyId = parseLegacyMegaMekId(idOrName);
    if (legacyId) {
      // Try direct lookup with parsed ID
      const byLegacyId = this.loader.getById(legacyId);
      if (byLegacyId && isLegacyEquipmentId(legacyId)) {
        return {
          found: true,
          equipment: byLegacyId,
          category: this.idToTypeMap.get(legacyId) || null,
        };
      }

      // Try name map lookup with parsed ID
      const mappedId = this.nameToIdMap.get(legacyId);
      if (mappedId) {
        const equipment = this.loader.getById(mappedId);
        if (equipment) {
          return {
            found: true,
            equipment,
            category: this.idToTypeMap.get(mappedId) || null,
          };
        }
      }
    }

    // Not found - suggest alternatives
    return {
      found: false,
      equipment: null,
      category: null,
      alternateIds: this.findSimilar(idOrName),
    };
  };

  /**
   * Find similar equipment IDs for a given name
   */
  private findSimilar(name: string): string[] {
    const normalized = this.normalizeName(name);
    const cached = this.similarCache.get(normalized);
    if (cached) return [...cached];
    const similar: string[] = [];

    // Simple substring matching
    this.similarIndex ??= Array.from(this.nameToIdMap.entries()).map(
      ([mappedName, id]) => [this.normalizeName(mappedName), id],
    );
    for (const [normalizedMapped, id] of this.similarIndex) {
      if (
        normalizedMapped.includes(normalized) ||
        normalized.includes(normalizedMapped)
      ) {
        if (!similar.includes(id)) {
          similar.push(id);
          if (similar.length === 5) break; // only the first 5 are returned
        }
      }
    }

    this.similarCache.set(normalized, similar);
    return [...similar]; // Return top 5 suggestions
  }

  /**
   * Get equipment by ID (type-safe version)
   */
  getWeapon = (id: string): IWeapon | null => {
    return this.loader.getWeaponById(id);
  };

  /**
   * Get ammunition by ID
   */
  getAmmunition = (id: string): IAmmunition | null => {
    return this.loader.getAmmunitionById(id);
  };

  /**
   * Get electronics by ID
   */
  getElectronics = (id: string): IElectronics | null => {
    return this.loader.getElectronicsById(id);
  };

  /**
   * Get misc equipment by ID
   */
  getMiscEquipment = (id: string): IMiscEquipment | null => {
    return this.loader.getMiscEquipmentById(id);
  };

  /**
   * Resolve an MTF equipment name to a canonical ID
   */
  resolveEquipmentName = (mtfName: string): string | null => {
    const result = this.lookup(mtfName);
    return result.found && result.equipment ? result.equipment.id : null;
  };

  /**
   * Get registry statistics
   */
  getStats = (): IRegistryStats => {
    const weapons = this.loader.getAllWeapons();
    const ammunition = this.loader.getAllAmmunition();
    const electronics = this.loader.getAllElectronics();
    const miscellaneous = this.loader.getAllMiscEquipment();

    const byTechBase: Record<string, number> = {};
    const byRulesLevel: Record<string, number> = {};

    const allEquipment = [
      ...weapons,
      ...ammunition,
      ...electronics,
      ...miscellaneous,
    ];

    allEquipment.forEach((eq) => {
      const tb = eq.techBase.toString();
      const rl = eq.rulesLevel.toString();
      byTechBase[tb] = (byTechBase[tb] || 0) + 1;
      byRulesLevel[rl] = (byRulesLevel[rl] || 0) + 1;
    });

    return {
      totalItems: allEquipment.length,
      weapons: weapons.length,
      ammunition: ammunition.length,
      electronics: electronics.length,
      miscellaneous: miscellaneous.length,
      byTechBase,
      byRulesLevel,
    };
  };

  /**
   * Check if registry is initialized and backed by a complete load
   */
  isReady = (): boolean => {
    return this.isInitialized && this.loader.getIsLoaded();
  };

  /**
   * Last load failure error, or null when idle, loading, interrupted, or ready.
   */
  getError = (): Error | null => {
    return this.lastError;
  };

  /**
   * Subscribe to readiness/error transitions.
   */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * Reset the registry (for testing)
   */
  reset = (): void => {
    this.clearNameMappings();
    this.isInitialized = false;
    this.lastError = null;
    this.inFlightInit = null;
    this.notifyListeners();
  };
}

const equipmentRegistryFactory: SingletonFactory<EquipmentRegistry> =
  createSingleton((): EquipmentRegistry => new EquipmentRegistry());

/**
 * Convenience function to get the registry instance
 */
export function getEquipmentRegistry(): EquipmentRegistry {
  return equipmentRegistryFactory.get();
}

/**
 * Reset the singleton (for testing)
 */
export function resetEquipmentRegistry(): void {
  equipmentRegistryFactory.reset();
}
