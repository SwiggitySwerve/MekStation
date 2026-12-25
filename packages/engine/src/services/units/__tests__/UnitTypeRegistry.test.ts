/**
 * UnitTypeRegistry Tests
 *
 * Tests for unit type handler registration and lookup
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { UnitCategory } from '@/types/validation/UnitValidationInterfaces';

import { createAerospaceHandler } from '../handlers/AerospaceUnitHandler';
import { createBattleArmorHandler } from '../handlers/BattleArmorUnitHandler';
import { createInfantryHandler } from '../handlers/InfantryUnitHandler';
import {
  initializeUnitTypeHandlers,
  resetHandlerInitialization,
} from '../handlers/initializeHandlers';
import { createVehicleHandler } from '../handlers/VehicleUnitHandler';
import {
  type UnitTypeRegistry,
  getUnitTypeRegistry,
} from '../UnitTypeRegistry';

// ============================================================================
// Tests
// ============================================================================

describe('UnitTypeRegistry', () => {
  beforeEach(() => {
    // Clear registry before each test
    const registry = getUnitTypeRegistry() as UnitTypeRegistry;
    registry.clear();
    resetHandlerInitialization();
  });

  afterEach(() => {
    // Clean up
    const registry = getUnitTypeRegistry() as UnitTypeRegistry;
    registry.clear();
    resetHandlerInitialization();
  });

  describe('singleton pattern', () => {
    it('should return the same instance', () => {
      const registry1 = getUnitTypeRegistry();
      const registry2 = getUnitTypeRegistry();
      expect(registry1).toBe(registry2);
    });
  });

  describe('handler registration', () => {
    it('should register a handler', () => {
      const handler = createVehicleHandler();
      getUnitTypeRegistry().register(handler);

      expect(getUnitTypeRegistry().isRegistered(UnitType.VEHICLE)).toBe(true);
    });

    it('should retrieve registered handler', () => {
      const handler = createVehicleHandler();
      getUnitTypeRegistry().register(handler);

      const retrieved = getUnitTypeRegistry().getHandler(UnitType.VEHICLE);
      expect(retrieved).toBeDefined();
      expect(retrieved?.unitType).toBe(UnitType.VEHICLE);
    });

    it('should return undefined for unregistered type', () => {
      const handler = getUnitTypeRegistry().getHandler(UnitType.VEHICLE);
      expect(handler).toBeUndefined();
    });

    it('should allow replacing handlers', () => {
      const handler1 = createVehicleHandler();
      const handler2 = createVehicleHandler();

      getUnitTypeRegistry().register(handler1);
      getUnitTypeRegistry().register(handler2);

      // Should not throw, just warn
      expect(getUnitTypeRegistry().isRegistered(UnitType.VEHICLE)).toBe(true);
    });
  });

  describe('multiple handler types', () => {
    it('should register multiple handler types', () => {
      getUnitTypeRegistry().register(createVehicleHandler());
      getUnitTypeRegistry().register(createAerospaceHandler());
      getUnitTypeRegistry().register(createBattleArmorHandler());

      expect(getUnitTypeRegistry().isRegistered(UnitType.VEHICLE)).toBe(true);
      expect(getUnitTypeRegistry().isRegistered(UnitType.AEROSPACE)).toBe(true);
      expect(getUnitTypeRegistry().isRegistered(UnitType.BATTLE_ARMOR)).toBe(
        true,
      );
    });

    it('should get all registered types', () => {
      getUnitTypeRegistry().register(createVehicleHandler());
      getUnitTypeRegistry().register(createAerospaceHandler());

      const types = getUnitTypeRegistry().getRegisteredTypes();
      expect(types).toContain(UnitType.VEHICLE);
      expect(types).toContain(UnitType.AEROSPACE);
      expect(types.length).toBe(2);
    });
  });

  describe('category filtering', () => {
    it('should get handlers by category', () => {
      getUnitTypeRegistry().register(createVehicleHandler());
      getUnitTypeRegistry().register(createAerospaceHandler());
      getUnitTypeRegistry().register(createBattleArmorHandler());
      getUnitTypeRegistry().register(createInfantryHandler());

      const vehicleHandlers = getUnitTypeRegistry().getHandlersByCategory(
        UnitCategory.VEHICLE,
      );
      expect(vehicleHandlers.length).toBe(1);
      expect(vehicleHandlers[0].unitType).toBe(UnitType.VEHICLE);

      const personnelHandlers = getUnitTypeRegistry().getHandlersByCategory(
        UnitCategory.PERSONNEL,
      );
      expect(personnelHandlers.length).toBe(2);
    });
  });

  describe('getHandlerForDocument', () => {
    it('should find handler for BLK document', () => {
      getUnitTypeRegistry().register(createVehicleHandler());

      const mockDoc = {
        blockVersion: 1,
        version: 'MAM0',
        unitType: 'Tank',
        mappedUnitType: UnitType.VEHICLE,
        name: 'Test',
        model: 'Test',
        year: 3025,
        type: 'IS Level 1',
        tonnage: 50,
        armor: [],
        equipmentByLocation: {},
        rawTags: {},
      };

      const handler = getUnitTypeRegistry().getHandlerForDocument(
        mockDoc as IBlkDocument,
      );
      expect(handler).toBeDefined();
      expect(handler?.unitType).toBe(UnitType.VEHICLE);
    });

    it('should return undefined for unsupported document', () => {
      // Don't register any handlers
      const mockDoc = {
        blockVersion: 1,
        version: 'MAM0',
        unitType: 'Tank',
        mappedUnitType: UnitType.VEHICLE,
        name: 'Test',
        model: 'Test',
        year: 3025,
        type: 'IS Level 1',
        tonnage: 50,
        armor: [],
        equipmentByLocation: {},
        rawTags: {},
      };

      const handler = getUnitTypeRegistry().getHandlerForDocument(
        mockDoc as IBlkDocument,
      );
      expect(handler).toBeUndefined();
    });
  });

  describe('statistics', () => {
    it('should return correct statistics', () => {
      getUnitTypeRegistry().register(createVehicleHandler());
      getUnitTypeRegistry().register(createAerospaceHandler());
      getUnitTypeRegistry().register(createBattleArmorHandler());

      const registry = getUnitTypeRegistry() as UnitTypeRegistry;
      const stats = registry.getStats();

      expect(stats.total).toBe(3);
      expect(stats.byCategory[UnitCategory.VEHICLE]).toBe(1);
      expect(stats.byCategory[UnitCategory.AEROSPACE]).toBe(1);
      expect(stats.byCategory[UnitCategory.PERSONNEL]).toBe(1);
    });

    it('should return handler count', () => {
      getUnitTypeRegistry().register(createVehicleHandler());
      getUnitTypeRegistry().register(createAerospaceHandler());

      const registry = getUnitTypeRegistry() as UnitTypeRegistry;
      expect(registry.getHandlerCount()).toBe(2);
    });
  });

  describe('initializeUnitTypeHandlers', () => {
    it('should register all handlers', () => {
      initializeUnitTypeHandlers();

      expect(getUnitTypeRegistry().isRegistered(UnitType.VEHICLE)).toBe(true);
      expect(getUnitTypeRegistry().isRegistered(UnitType.AEROSPACE)).toBe(true);
      expect(getUnitTypeRegistry().isRegistered(UnitType.BATTLE_ARMOR)).toBe(
        true,
      );
      expect(getUnitTypeRegistry().isRegistered(UnitType.INFANTRY)).toBe(true);
      expect(getUnitTypeRegistry().isRegistered(UnitType.PROTOMECH)).toBe(true);
      expect(getUnitTypeRegistry().isRegistered(UnitType.DROPSHIP)).toBe(true);
      expect(getUnitTypeRegistry().isRegistered(UnitType.WARSHIP)).toBe(true);
    });

    it('should not re-register on second call', () => {
      initializeUnitTypeHandlers();
      const count1 = (
        getUnitTypeRegistry() as UnitTypeRegistry
      ).getHandlerCount();

      initializeUnitTypeHandlers();
      const count2 = (
        getUnitTypeRegistry() as UnitTypeRegistry
      ).getHandlerCount();

      expect(count1).toBe(count2);
    });
  });
});
