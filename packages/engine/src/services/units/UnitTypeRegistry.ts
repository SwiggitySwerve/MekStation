/**
 * Unit Type Registry
 *
 * Central registry for unit type handlers. Provides polymorphic dispatch
 * to the appropriate handler based on unit type.
 */

import { logger } from '@/utils/logger';

import type { IBlkDocument } from '../../types/formats/BlkFormat';
import type { IBaseUnit } from '../../types/unit/BaseUnitInterfaces';

import { UnitType } from '../../types/unit/BattleMechInterfaces';
import {
  type IUnitTypeHandler,
  type IUnitTypeRegistry,
} from '../../types/unit/UnitTypeHandler';
import {
  createSingleton,
  type SingletonFactory,
} from '../core/createSingleton';
import { FixedWingSupportUnitHandler } from './handlers/FixedWingSupportUnitHandler';

/**
 * Unit Type Registry Singleton
 *
 * Manages registration and lookup of unit type handlers.
 * Use getUnitTypeRegistry() to access the singleton instance.
 */
class UnitTypeRegistry implements IUnitTypeRegistry {
  private readonly fixedWingSupport = new FixedWingSupportUnitHandler();
  private readonly handlers: Map<UnitType, IUnitTypeHandler> = new Map();

  /**
   * Register a handler for a unit type
   */
  register = <T extends IBaseUnit>(handler: IUnitTypeHandler<T>): void => {
    if (this.handlers.has(handler.unitType)) {
      logger.warn(
        `[UnitTypeRegistry] Replacing existing handler for ${handler.unitType}`,
      );
    }
    this.handlers.set(handler.unitType, handler as IUnitTypeHandler);
  };

  /**
   * Get handler for a unit type
   */
  getHandler = (unitType: UnitType): IUnitTypeHandler | undefined => {
    return this.handlers.get(unitType);
  };

  /**
   * Get handler for a BLK document based on unit type tag
   */
  getHandlerForDocument = (
    document: IBlkDocument,
  ): IUnitTypeHandler | undefined => {
    if (
      this.fixedWingSupport.canHandle(document) &&
      this.handlers.has(UnitType.CONVENTIONAL_FIGHTER)
    )
      return this.fixedWingSupport;
    // First try the mapped unit type
    const handler = this.handlers.get(document.mappedUnitType);
    if (handler) {
      return handler;
    }

    // Fall back to checking each handler's canHandle method
    const handlers = Array.from(this.handlers.values());
    for (const h of handlers) {
      if (h.canHandle(document)) {
        return h;
      }
    }

    return undefined;
  };

  /**
   * Check if a unit type is registered
   */
  isRegistered = (unitType: UnitType): boolean => {
    return this.handlers.has(unitType);
  };

  /**
   * Get all registered unit types
   */
  getRegisteredTypes = (): readonly UnitType[] => {
    return Array.from(this.handlers.keys());
  };

  /**
   * Clear all registered handlers (for testing)
   */
  clear = (): void => {
    this.handlers.clear();
  };
}

const unitTypeRegistryFactory: SingletonFactory<UnitTypeRegistry> =
  createSingleton((): UnitTypeRegistry => new UnitTypeRegistry());

/**
 * Get the singleton unit type registry instance
 */
export function getUnitTypeRegistry(): IUnitTypeRegistry {
  return unitTypeRegistryFactory.get();
}

/**
 * Reset the singleton (for testing)
 */
export function resetUnitTypeRegistry(): void {
  unitTypeRegistryFactory.reset();
}

// Export the internal class for testing
export { UnitTypeRegistry };
