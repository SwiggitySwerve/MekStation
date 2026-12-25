/**
 * Equipment Lookup Service
 *
 * Provides access to equipment definitions with filtering and search.
 * Uses JSON-based equipment loading as primary source with hardcoded
 * TypeScript constants as fallback during transition.
 */
import type { TechBase } from '@/types/enums/TechBase';
import type { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import {
  EquipmentCategory,
  type IEquipmentItem,
  type IWeapon,
  type IAmmunition,
} from '@/types/equipment';
import { MiscEquipmentCategory } from '@/types/equipment/MiscEquipmentTypes';
import { retiredEquipment } from '@/utils/construction/equipmentBV/sourceLookupAliases';
import { weaponCategoryToEquipmentCategory } from '@/utils/equipment/categoryRegistry';
import {
  getAllAmmunition as getAllAmmunitionFallback,
  getAllEquipmentItems as getAllEquipmentItemsFallback,
  getAllWeapons as getAllWeaponsFallback,
} from '@/utils/equipment/equipmentAggregation';
import { AMS_WEAPON_IDS } from '@/utils/equipment/equipmentConstants';
import { isOfTechBase } from '@/utils/equipment/equipmentTechSide';
import { logger } from '@/utils/logger';
import { isAvailableInYear } from '@/utils/temporal/availabilityUtils';

import type { IEquipmentQueryCriteria } from '../core/types';

import {
  getEquipmentLoader,
  type IEquipmentLoadResult,
} from './EquipmentLoaderService';

/**
 * Equipment lookup service interface
 */
export interface IEquipmentLookupService {
  // Initialization
  initialize(): Promise<void>;
  isInitialized(): boolean;

  // Single-criterion lookups
  getById(id: string): IEquipmentItem | undefined;
  getByCategory(category: EquipmentCategory): IEquipmentItem[];
  getByTechBase(techBase: TechBase): IEquipmentItem[];
  getByEra(year: number): IEquipmentItem[];
  search(query: string): IEquipmentItem[];

  // Combined filter query
  query(criteria: IEquipmentQueryCriteria): IEquipmentItem[];

  // Bulk accessors
  getAllWeapons(): IWeapon[];
  getAllAmmunition(): IAmmunition[];
  /** Existing BattleMech browser inventory; lookup/search retain additional misc items. */
  getAllEquipment(): IEquipmentItem[];
  /** Family picker inventory; unknown applicability retains legacy browser membership. */
  getBrowserEquipment(unitType: UnitType): IEquipmentItem[];

  // Source info
  getDataSource(): 'json' | 'fallback';
  getLoadResult(): IEquipmentLoadResult | null;
}

/**
 * Categories of misc equipment to exclude from browser
 * (handled by Structure tab configuration)
 */
const EXCLUDED_MISC_CATEGORIES: readonly MiscEquipmentCategory[] = [
  MiscEquipmentCategory.JUMP_JET,
  MiscEquipmentCategory.HEAT_SINK,
];

function groupById(
  items: readonly IEquipmentItem[],
): ReadonlyMap<string, readonly IEquipmentItem[]> {
  const byId = new Map<string, IEquipmentItem[]>();
  for (const item of items) {
    const same = byId.get(item.id);
    if (same) same.push(item);
    else byId.set(item.id, [item]);
  }
  return byId;
}

/**
 * Equipment Lookup Service implementation
 *
 * Uses JSON-based EquipmentLoaderService as primary data source.
 * Falls back to hardcoded TypeScript constants if JSON loading fails.
 */
export class EquipmentLookupService implements IEquipmentLookupService {
  private equipmentCache: IEquipmentItem[] | null = null;
  /** The items of the cached list by id, in the order of the list. */
  private itemsById: ReadonlyMap<string, readonly IEquipmentItem[]> = new Map();
  private browserEquipmentCache: IEquipmentItem[] | null = null;
  private readonly lookupOnlyEquipment = new Set<IEquipmentItem>();
  private equipmentCacheSource: 'json' | 'fallback' | null = null;
  private initPromise: Promise<void> | null = null;
  private initialized = false;
  private loadResult: IEquipmentLoadResult | null = null;

  /**
   * Initialize the service by loading equipment from JSON files.
   * Falls back to hardcoded constants if loading fails.
   * Safe to call multiple times - subsequent calls return the same promise.
   */
  initialize = async (): Promise<void> => {
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = this.doInitialize();
    return this.initPromise;
  };

  /**
   * Internal initialization logic
   */
  private async doInitialize(): Promise<void> {
    try {
      const loader = getEquipmentLoader();

      // Only load if not already loaded
      if (!loader.getIsLoaded()) {
        this.loadResult = await loader.loadOfficialEquipment();
      } else {
        // Already loaded, create a synthetic result
        this.loadResult = {
          success: true,
          itemsLoaded: loader.getTotalCount(),
          errors: [],
          warnings: [],
        };
      }

      if (this.getDataSource() === 'fallback') {
        logger.warn(
          `[EquipmentLookupService] JSON loading failed or insufficient items (${this.loadResult.itemsLoaded}), using hardcoded fallback. ` +
            `Errors: ${this.loadResult.errors.join(', ')}`,
        );
      } else {
        logger.debug(
          `[EquipmentLookupService] Loaded ${this.loadResult.itemsLoaded} equipment items from JSON`,
        );
      }
    } catch (error) {
      logger.error(
        '[EquipmentLookupService] Failed to initialize from JSON:',
        error,
      );
      this.loadResult = {
        success: false,
        itemsLoaded: 0,
        errors: [error instanceof Error ? error.message : String(error)],
        warnings: [],
      };
    }

    const loaded = getEquipmentLoader().getIsLoaded();
    this.initialized = loaded;
    if (!loaded) {
      // Allow subsequent initialize() calls to retry after a failed or
      // interrupted load rather than latching the failed promise forever.
      this.initPromise = null;
    }
    // Clear caches so next access rebuilds with the live source.
    this.equipmentCache = null;
    this.browserEquipmentCache = null;
    this.lookupOnlyEquipment.clear();
  }

  /**
   * Check if the service has been initialized
   */
  isInitialized = (): boolean => {
    return this.initialized;
  };

  /**
   * Get the current data source being used
   */
  getDataSource = (): 'json' | 'fallback' => {
    return getEquipmentLoader().getIsLoaded() ? 'json' : 'fallback';
  };

  /**
   * Get the result of the last load operation
   */
  getLoadResult = (): IEquipmentLoadResult | null => {
    return this.loadResult;
  };

  /**
   * Build equipment items from the JSON loader
   */
  private buildEquipmentItemsFromLoader(): IEquipmentItem[] {
    const items: IEquipmentItem[] = [];
    const loader = getEquipmentLoader();

    // Weapons - use centralized category registry
    for (const weapon of loader.getAllWeapons()) {
      const category = weaponCategoryToEquipmentCategory(weapon.category);

      const additionalCategories = AMS_WEAPON_IDS.includes(weapon.id)
        ? [EquipmentCategory.MISC_EQUIPMENT]
        : undefined;

      items.push({
        id: weapon.id,
        name: weapon.name,
        ammoPerTon: weapon.ammoPerTon,
        flags: weapon.flags,
        allowedUnitTypes: weapon.allowedUnitTypes,
        special: weapon.special,
        category,
        additionalCategories,
        techBase: weapon.techBase,
        sharedTechBase: weapon.sharedTechBase,
        rulesLevel: weapon.rulesLevel,
        weight: weapon.weight,
        heat: weapon.heat,
        damage: weapon.damage,
        ranges: weapon.ranges,
        criticalSlots: weapon.criticalSlots,
        costCBills: weapon.costCBills,
        battleValue: weapon.battleValue,
        introductionYear: weapon.introductionYear,
        extinctionYear: weapon.extinctionYear,
        reintroductionYear: weapon.reintroductionYear,
        variableEquipmentId: weapon.variableEquipmentId,
      });
    }

    // Ammunition
    for (const ammo of loader.getAllAmmunition()) {
      items.push({
        id: ammo.id,
        name: ammo.name,
        category: EquipmentCategory.AMMUNITION,
        allowedUnitTypes: ammo.allowedUnitTypes,
        techBase: ammo.techBase,
        sharedTechBase: ammo.sharedTechBase,
        rulesLevel: ammo.rulesLevel,
        weight: ammo.weight,
        criticalSlots: ammo.criticalSlots,
        costCBills: ammo.costPerTon,
        compatibleWeaponIds: ammo.compatibleWeaponIds,
        battleValue: ammo.battleValue,
        introductionYear: ammo.introductionYear,
        extinctionYear: ammo.extinctionYear,
        reintroductionYear: ammo.reintroductionYear,
      });
    }

    // Electronics
    for (const electronics of loader.getAllElectronics()) {
      items.push({
        id: electronics.id,
        name: electronics.name,
        category: EquipmentCategory.ELECTRONICS,
        allowedUnitTypes: electronics.allowedUnitTypes,
        techBase: electronics.techBase,
        sharedTechBase: electronics.sharedTechBase,
        rulesLevel: electronics.rulesLevel,
        weight: electronics.weight,
        criticalSlots: electronics.criticalSlots,
        costCBills: electronics.costCBills,
        battleValue: electronics.battleValue,
        introductionYear: electronics.introductionYear,
        extinctionYear: electronics.extinctionYear,
        reintroductionYear: electronics.reintroductionYear,
        variableEquipmentId: electronics.variableEquipmentId,
      });
    }

    // Misc Equipment (excluding Jump Jets and Heat Sinks - handled by Structure tab)
    for (const misc of loader.getAllMiscEquipment()) {
      if (EXCLUDED_MISC_CATEGORIES.includes(misc.category)) {
        continue;
      }

      const isNativeClaw = misc.id === 'claw';
      const item: IEquipmentItem = {
        id: misc.id,
        name: misc.name,
        // MiscType.java:3982-3992 gives the native Claw the physical-weapon flag.
        category: isNativeClaw
          ? EquipmentCategory.PHYSICAL_WEAPON
          : EquipmentCategory.MISC_EQUIPMENT,
        allowedUnitTypes: misc.allowedUnitTypes,
        techBase: misc.techBase,
        sharedTechBase: misc.sharedTechBase,
        rulesLevel: misc.rulesLevel,
        weight: misc.weight,
        criticalSlots: misc.criticalSlots,
        costCBills: misc.costCBills,
        battleValue: misc.battleValue,
        introductionYear: misc.introductionYear,
        extinctionYear: misc.extinctionYear,
        reintroductionYear: misc.reintroductionYear,
        variableEquipmentId: isNativeClaw ? misc.id : misc.variableEquipmentId,
      };
      items.push(item);
      // Retain these definitions for resolution without expanding the existing
      // BattleMech browser. Track records, since physical weapons can share IDs.
      if (
        misc.category === MiscEquipmentCategory.MISCELLANEOUS ||
        misc.category === MiscEquipmentCategory.UNKNOWN
      ) {
        this.lookupOnlyEquipment.add(item);
      }
    }

    return items;
  }

  /**
   * Get cached equipment list (from JSON or fallback)
   */
  private getEquipment(): IEquipmentItem[] {
    const source = this.getDataSource();
    if (!this.equipmentCache || this.equipmentCacheSource !== source) {
      this.lookupOnlyEquipment.clear();
      this.browserEquipmentCache = null;
      if (source === 'json') {
        this.equipmentCache = this.buildEquipmentItemsFromLoader();
      } else {
        this.equipmentCache = getAllEquipmentItemsFallback();
      }
      this.itemsById = groupById(this.equipmentCache);
      this.equipmentCacheSource = source;
    }
    return this.equipmentCache;
  }

  /** Every item with this id. Loading one unit asks for many ids, so the
   * whole catalog is not walked for each. */
  private withId(id: string): readonly IEquipmentItem[] {
    this.getEquipment();
    return this.itemsById.get(id) ?? [];
  }

  /**
   * Get equipment by unique identifier
   */
  getById = (id: string): IEquipmentItem | undefined => {
    const retired = retiredEquipment(id);
    return retired
      ? this.getMountedById(retired.id, retired.isAmmo)
      : this.withId(id)[0];
  };

  /**
   * A mount's own record. Some ammunition ids equal their launcher's (mrm-20,
   * clan-streak-srm-4, clan-lb-10-x-ac, ams), so an ammo mount must not take the
   * first item with its id.
   */
  getMountedById = (id: string, isAmmo: boolean): IEquipmentItem | undefined =>
    this.withId(id).find(
      (e) => (e.category === EquipmentCategory.AMMUNITION) === isAmmo,
    ) ?? this.getById(id);

  /**
   * Get all equipment in a given category
   */
  getByCategory = (category: EquipmentCategory): IEquipmentItem[] => {
    return this.getEquipment().filter((e) => e.category === category);
  };

  /**
   * Get equipment compatible with a tech base
   */
  getByTechBase = (techBase: TechBase): IEquipmentItem[] => {
    return this.getEquipment().filter((e) => isOfTechBase(e, techBase));
  };

  /**
   * Get equipment available in a given year
   */
  getByEra = (year: number): IEquipmentItem[] => {
    return this.getEquipment().filter((e) => isAvailableInYear(e, year));
  };

  /**
   * Search equipment by name substring (case-insensitive)
   */
  search = (queryStr: string): IEquipmentItem[] => {
    const lowerQuery = queryStr.toLowerCase();
    return this.getEquipment().filter((e) =>
      e.name.toLowerCase().includes(lowerQuery),
    );
  };

  /**
   * Query equipment with multiple filter criteria
   */
  query = (criteria: IEquipmentQueryCriteria): IEquipmentItem[] => {
    let results = this.getEquipment();

    // Filter by category
    if (criteria.category !== undefined) {
      results = results.filter((e) => e.category === criteria.category);
    }

    // Filter by tech base
    if (criteria.techBase !== undefined) {
      const techBase = criteria.techBase;
      results = results.filter((e) => isOfTechBase(e, techBase));
    }

    // Filter by availability in the requested year
    if (criteria.year !== undefined) {
      results = results.filter((e) => isAvailableInYear(e, criteria.year!));
    }

    // Filter by name query
    if (criteria.nameQuery !== undefined && criteria.nameQuery.length > 0) {
      const lowerQuery = criteria.nameQuery.toLowerCase();
      results = results.filter((e) =>
        e.name.toLowerCase().includes(lowerQuery),
      );
    }

    // Filter by rules level
    if (criteria.rulesLevel !== undefined) {
      results = results.filter((e) => e.rulesLevel === criteria.rulesLevel);
    }

    // Filter by max weight
    if (criteria.maxWeight !== undefined) {
      results = results.filter((e) => e.weight <= criteria.maxWeight!);
    }

    // Filter by max slots
    if (criteria.maxSlots !== undefined) {
      results = results.filter((e) => e.criticalSlots <= criteria.maxSlots!);
    }

    return results;
  };

  /**
   * Get all weapon definitions
   */
  getAllWeapons = (): IWeapon[] => {
    if (this.getDataSource() === 'json') {
      return getEquipmentLoader().getAllWeapons();
    }
    return getAllWeaponsFallback() as IWeapon[];
  };

  /**
   * Get all ammunition definitions
   */
  getAllAmmunition = (): IAmmunition[] => {
    if (this.getDataSource() === 'json') {
      return getEquipmentLoader().getAllAmmunition();
    }
    return getAllAmmunitionFallback() as IAmmunition[];
  };

  /**
   * Get the existing BattleMech browser inventory. Miscellaneous/unknown
   * definitions remain available through getById, search and query.
   */
  getAllEquipment = (): IEquipmentItem[] => {
    const items = this.getEquipment();
    return (this.browserEquipmentCache ??= items.filter(
      (item) => !this.lookupOnlyEquipment.has(item),
    ));
  };

  getBrowserEquipment = (unitType: UnitType): IEquipmentItem[] =>
    this.getEquipment().filter((item) =>
      item.allowedUnitTypes === undefined
        ? !this.lookupOnlyEquipment.has(item)
        : item.allowedUnitTypes.includes(unitType),
    );
}

// Singleton instance with lazy initialization
const equipmentLookupServiceFactory: SingletonFactory<EquipmentLookupService> =
  createSingleton((): EquipmentLookupService => new EquipmentLookupService());

export function getEquipmentLookupService(): EquipmentLookupService {
  return equipmentLookupServiceFactory.get();
}

export function resetEquipmentLookupService(): void {
  equipmentLookupServiceFactory.reset();
}
