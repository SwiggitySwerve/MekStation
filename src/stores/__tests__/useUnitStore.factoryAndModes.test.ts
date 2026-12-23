/**
 * Unit store factory, configuration modes and tech base scenarios.
 * The action groups are covered in useUnitStore.test.ts.
 */

import { createUnitStore, createNewUnitStore } from '@/stores/useUnitStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import {
  MechConfiguration,
  LAMMode,
  QuadVeeMode,
} from '@/types/construction/MechConfigurationSystem';
import {
  TechBaseMode,
  TechBaseComponent,
} from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import {
  createDefaultUnitState,
  generateUnitId,
  CreateUnitOptions,
} from '@/unit-editor/unitState';

import {
  setupMockLocalStorage,
  createTestStore,
  createISTestStore,
  createClanTestStore,
  expectAllComponentTechBases,
  expectTechBaseMode,
} from './storeTestHelpers';

describe('Unit Store', () => {
  let mockStorage: ReturnType<typeof setupMockLocalStorage>;

  beforeEach(() => {
    mockStorage = setupMockLocalStorage();
  });

  afterEach(() => {
    mockStorage.cleanup();
  });

  // ===========================================================================
  // generateUnitId Tests
  // ===========================================================================
  describe('generateUnitId()', () => {
    it('should generate unique IDs', () => {
      const id1 = generateUnitId();
      const id2 = generateUnitId();

      expect(id1).not.toBe(id2);
    });
  });

  // ===========================================================================
  // createDefaultUnitState Tests
  // ===========================================================================
  describe('createDefaultUnitState()', () => {
    it('should create state with provided options', () => {
      const options: CreateUnitOptions = {
        name: 'Test Mech',
        tonnage: 75,
        techBase: TechBase.INNER_SPHERE,
        walkMP: 4,
      };

      const state = createDefaultUnitState(options);

      expect(state.name).toBe('Test Mech');
      expect(state.tonnage).toBe(75);
      expect(state.techBase).toBe(TechBase.INNER_SPHERE);
      expect(state.engineRating).toBe(300); // 75 * 4
    });

    it('should use provided ID if given', () => {
      const options: CreateUnitOptions = {
        id: 'custom-id-123',
        name: 'Test',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      };

      const state = createDefaultUnitState(options);

      expect(state.id).toBe('custom-id-123');
    });

    it('should generate ID if not provided', () => {
      const options: CreateUnitOptions = {
        name: 'Test',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      };

      const state = createDefaultUnitState(options);

      // UUIDs are 36 characters: 8-4-4-4-12 format (UUID v4)
      expect(state.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    });

    it('should default to a standard cockpit', () => {
      const state = createDefaultUnitState({
        name: 'Test',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });

      expect(state.cockpitType).toBe(CockpitType.STANDARD);
    });

    it('should set isModified to true for new units', () => {
      const state = createDefaultUnitState({
        name: 'Test',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });

      expect(state.isModified).toBe(true);
    });

    it('should set creation timestamps', () => {
      const before = Date.now();
      const state = createDefaultUnitState({
        name: 'Test',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
      const after = Date.now();

      expect(state.createdAt).toBeGreaterThanOrEqual(before);
      expect(state.createdAt).toBeLessThanOrEqual(after);
      expect(state.lastModifiedAt).toBe(state.createdAt);
    });
  });

  // ===========================================================================
  // createUnitStore Tests
  // ===========================================================================
  describe('createUnitStore()', () => {
    it('should create store with provided initial state', () => {
      const initialState = createDefaultUnitState({
        name: 'Test Mech',
        tonnage: 75,
        techBase: TechBase.CLAN,
      });

      const store = createUnitStore(initialState);
      const state = store.getState();

      expect(state.name).toBe('Test Mech');
      expect(state.tonnage).toBe(75);
      expect(state.techBase).toBe(TechBase.CLAN);
    });
  });

  // ===========================================================================
  // createNewUnitStore Tests
  // ===========================================================================
  describe('createNewUnitStore()', () => {
    it('should create store from options', () => {
      const store = createNewUnitStore({
        name: 'New Unit',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });

      const state = store.getState();

      expect(state.name).toBe('New Unit');
      expect(state.tonnage).toBe(50);
      // UUIDs are 36 characters: 8-4-4-4-12 format (UUID v4)
      expect(state.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    });
  });

  // ===========================================================================
  // Name Actions Tests
  // ===========================================================================
  describe('setName()', () => {
    it('should mark as modified', () => {
      const store = createTestStore();
      store.getState().markModified(false);

      store.getState().setName('New Name');

      expect(store.getState().isModified).toBe(true);
    });

    it('should update lastModifiedAt', () => {
      const store = createTestStore();

      // Wait a bit to ensure time difference
      const later = Date.now() + 1;
      jest.spyOn(Date, 'now').mockReturnValue(later);

      store.getState().setName('New Name');

      expect(store.getState().lastModifiedAt).toBe(later);

      jest.restoreAllMocks();
    });
  });

  // ===========================================================================
  // Tech Base Mode Actions Tests
  // ===========================================================================
  describe('setTechBaseMode()', () => {
    it('should mark as modified when changing tech base mode', () => {
      const store = createTestStore();
      store.getState().markModified(false);

      store.getState().setTechBaseMode(TechBaseMode.CLAN);

      expect(store.getState().isModified).toBe(true);
    });
  });

  // ===========================================================================
  // Component Tech Base Actions Tests
  // ===========================================================================
  describe('setComponentTechBase()', () => {
    it('should update individual component tech base', () => {
      const store = createISTestStore();

      store
        .getState()
        .setComponentTechBase(TechBaseComponent.ENGINE, TechBase.CLAN);

      expect(store.getState().componentTechBases.engine).toBe(TechBase.CLAN);
      // Other components remain unchanged
      expect(store.getState().componentTechBases.chassis).toBe(
        TechBase.INNER_SPHERE,
      );
    });

    it('should mark as modified', () => {
      const store = createTestStore();
      store.getState().markModified(false);

      store
        .getState()
        .setComponentTechBase(TechBaseComponent.ARMOR, TechBase.CLAN);

      expect(store.getState().isModified).toBe(true);
    });
  });

  describe('setAllComponentTechBases()', () => {
    it('should replace all component tech bases', () => {
      const store = createISTestStore();

      const newTechBases = {
        chassis: TechBase.CLAN,
        gyro: TechBase.CLAN,
        engine: TechBase.CLAN,
        heatsink: TechBase.INNER_SPHERE,
        targeting: TechBase.INNER_SPHERE,
        myomer: TechBase.INNER_SPHERE,
        movement: TechBase.CLAN,
        armor: TechBase.CLAN,
      };

      store.getState().setAllComponentTechBases(newTechBases);

      expect(store.getState().componentTechBases).toEqual(newTechBases);
    });
  });

  // ===========================================================================
  // Cockpit Actions Tests
  // ===========================================================================
  describe('setCockpitType()', () => {
    it('should update cockpit type', () => {
      const store = createTestStore();

      store.getState().setCockpitType(CockpitType.SMALL);

      expect(store.getState().cockpitType).toBe(CockpitType.SMALL);
    });
  });

  // ===========================================================================
  // Armor Actions Tests
  // ===========================================================================
  describe('setArmorType()', () => {
    it('should cap armor tonnage when switching to more efficient armor type', () => {
      const store = createISTestStore({ tonnage: 75 });
      store.getState().setArmorTonnage(19.5);

      store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);

      expect(store.getState().armorTonnage).toBeLessThan(19.5);
    });

    it('should not increase armor tonnage when switching armor types', () => {
      const store = createISTestStore({ tonnage: 75 });
      store.getState().setArmorTonnage(10);

      store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);

      expect(store.getState().armorTonnage).toBe(10);
    });

    it('should cap tonnage to max useful for Heavy Ferro-Fibrous', () => {
      const store = createISTestStore({ tonnage: 75 });
      store.getState().setArmorTonnage(20);

      store.getState().setArmorType(ArmorTypeEnum.HEAVY_FERRO);

      expect(store.getState().armorTonnage).toBeLessThanOrEqual(13);
    });

    it('should preserve tonnage when under max useful for new armor type', () => {
      const store = createISTestStore({ tonnage: 75 });
      store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
      store.getState().setArmorTonnage(5);

      store.getState().setArmorType(ArmorTypeEnum.STANDARD);

      expect(store.getState().armorTonnage).toBe(5);
    });

    it('should handle edge case of zero armor tonnage', () => {
      const store = createISTestStore({ tonnage: 50 });
      store.getState().setArmorTonnage(0);

      store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);

      expect(store.getState().armorTonnage).toBe(0);
    });

    it('should cap correctly for light mechs', () => {
      const store = createISTestStore({ tonnage: 20 });
      store.getState().setArmorTonnage(10);

      store.getState().setArmorType(ArmorTypeEnum.HEAVY_FERRO);

      expect(store.getState().armorTonnage).toBeLessThanOrEqual(4);
    });

    it('should cap correctly for assault mechs', () => {
      const store = createISTestStore({ tonnage: 100 });
      store.getState().setArmorTonnage(25);

      store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);

      expect(store.getState().armorTonnage).toBeLessThanOrEqual(24);
    });
  });

  // ===========================================================================
  // Metadata Actions Tests
  // ===========================================================================
  describe('markModified()', () => {
    it('should set isModified to true by default', () => {
      const store = createTestStore();
      store.setState({ isModified: false });

      store.getState().markModified();

      expect(store.getState().isModified).toBe(true);
    });

    it('should update lastModifiedAt', () => {
      const store = createTestStore();

      const later = Date.now() + 1000;
      jest.spyOn(Date, 'now').mockReturnValue(later);

      store.getState().markModified();

      expect(store.getState().lastModifiedAt).toBe(later);

      jest.restoreAllMocks();
    });
  });

  // ===========================================================================
  // Tech Base Switching Scenarios
  // ===========================================================================
  describe('Tech Base Switching Scenarios', () => {
    it('should handle IS to Clan switch correctly', () => {
      const store = createISTestStore();

      // Verify initial IS state
      expectTechBaseMode(store, TechBaseMode.INNER_SPHERE);
      expectAllComponentTechBases(
        store.getState().componentTechBases,
        TechBase.INNER_SPHERE,
      );

      // Switch to Clan
      store.getState().setTechBaseMode(TechBaseMode.CLAN);

      // Verify Clan state
      expectTechBaseMode(store, TechBaseMode.CLAN);
      expectAllComponentTechBases(
        store.getState().componentTechBases,
        TechBase.CLAN,
      );
    });

    it('should handle Clan to IS switch correctly', () => {
      const store = createClanTestStore();

      // Verify initial Clan state
      expectTechBaseMode(store, TechBaseMode.CLAN);
      expectAllComponentTechBases(
        store.getState().componentTechBases,
        TechBase.CLAN,
      );

      // Switch to IS
      store.getState().setTechBaseMode(TechBaseMode.INNER_SPHERE);

      // Verify IS state
      expectTechBaseMode(store, TechBaseMode.INNER_SPHERE);
      expectAllComponentTechBases(
        store.getState().componentTechBases,
        TechBase.INNER_SPHERE,
      );
    });

    it('should handle IS to mixed mode correctly', () => {
      const store = createISTestStore();

      // Set specific components before switching to mixed
      store
        .getState()
        .setComponentTechBase(TechBaseComponent.ENGINE, TechBase.CLAN);
      store
        .getState()
        .setComponentTechBase(TechBaseComponent.HEATSINK, TechBase.CLAN);

      // Switch to mixed
      store.getState().setTechBaseMode(TechBaseMode.MIXED);

      // Verify preserved settings
      expect(store.getState().componentTechBases.engine).toBe(TechBase.CLAN);
      expect(store.getState().componentTechBases.heatsink).toBe(TechBase.CLAN);
      expect(store.getState().componentTechBases.chassis).toBe(
        TechBase.INNER_SPHERE,
      );
    });

    it('should reset mixed settings when switching back to non-mixed', () => {
      const store = createISTestStore();

      // Switch to mixed and set varied tech bases
      store.getState().setTechBaseMode(TechBaseMode.MIXED);
      store
        .getState()
        .setComponentTechBase(TechBaseComponent.ENGINE, TechBase.CLAN);
      store
        .getState()
        .setComponentTechBase(TechBaseComponent.ARMOR, TechBase.CLAN);

      // Switch to Clan (non-mixed)
      store.getState().setTechBaseMode(TechBaseMode.CLAN);

      // All should be Clan now
      expectAllComponentTechBases(
        store.getState().componentTechBases,
        TechBase.CLAN,
      );
    });
  });

  // ===========================================================================
  // LAM Mode Actions Tests
  // ===========================================================================
  describe('setLAMMode()', () => {
    it('should update LAM mode when configuration is LAM', () => {
      const store = createTestStore();
      store.setState({ configuration: MechConfiguration.LAM });

      store.getState().setLAMMode(LAMMode.AIRMECH);

      expect(store.getState().lamMode).toBe(LAMMode.AIRMECH);
    });

    it('should set LAM mode to FIGHTER', () => {
      const store = createTestStore();
      store.setState({ configuration: MechConfiguration.LAM });

      store.getState().setLAMMode(LAMMode.FIGHTER);

      expect(store.getState().lamMode).toBe(LAMMode.FIGHTER);
    });

    it('should not update LAM mode when configuration is not LAM', () => {
      const store = createTestStore();
      // Default configuration is BIPED

      store.getState().setLAMMode(LAMMode.AIRMECH);

      // Should remain at default MECH mode
      expect(store.getState().lamMode).toBe(LAMMode.MECH);
    });

    it('should not update LAM mode for QUAD configuration', () => {
      const store = createTestStore();
      store.setState({ configuration: MechConfiguration.QUAD });

      store.getState().setLAMMode(LAMMode.FIGHTER);

      expect(store.getState().lamMode).toBe(LAMMode.MECH);
    });

    it('should mark as modified when changing LAM mode', () => {
      const store = createTestStore();
      store.setState({ configuration: MechConfiguration.LAM });
      store.getState().markModified(false);

      store.getState().setLAMMode(LAMMode.AIRMECH);

      expect(store.getState().isModified).toBe(true);
    });

    it('should update lastModifiedAt when changing LAM mode', () => {
      const store = createTestStore();
      store.setState({ configuration: MechConfiguration.LAM });

      const later = Date.now() + 1000;
      jest.spyOn(Date, 'now').mockReturnValue(later);

      store.getState().setLAMMode(LAMMode.FIGHTER);

      expect(store.getState().lastModifiedAt).toBe(later);

      jest.restoreAllMocks();
    });
  });

  // ===========================================================================
  // QuadVee Mode Actions Tests
  // ===========================================================================
  describe('setQuadVeeMode()', () => {
    it('should update QuadVee mode when configuration is QuadVee', () => {
      const store = createTestStore();
      store.setState({ configuration: MechConfiguration.QUADVEE });

      store.getState().setQuadVeeMode(QuadVeeMode.VEHICLE);

      expect(store.getState().quadVeeMode).toBe(QuadVeeMode.VEHICLE);
    });

    it('should not update QuadVee mode when configuration is not QuadVee', () => {
      const store = createTestStore();
      // Default configuration is BIPED

      store.getState().setQuadVeeMode(QuadVeeMode.VEHICLE);

      // Should remain at default MECH mode
      expect(store.getState().quadVeeMode).toBe(QuadVeeMode.MECH);
    });

    it('should not update QuadVee mode for QUAD configuration', () => {
      const store = createTestStore();
      store.setState({ configuration: MechConfiguration.QUAD });

      store.getState().setQuadVeeMode(QuadVeeMode.VEHICLE);

      expect(store.getState().quadVeeMode).toBe(QuadVeeMode.MECH);
    });

    it('should not update QuadVee mode for LAM configuration', () => {
      const store = createTestStore();
      store.setState({ configuration: MechConfiguration.LAM });

      store.getState().setQuadVeeMode(QuadVeeMode.VEHICLE);

      expect(store.getState().quadVeeMode).toBe(QuadVeeMode.MECH);
    });

    it('should mark as modified when changing QuadVee mode', () => {
      const store = createTestStore();
      store.setState({ configuration: MechConfiguration.QUADVEE });
      store.getState().markModified(false);

      store.getState().setQuadVeeMode(QuadVeeMode.VEHICLE);

      expect(store.getState().isModified).toBe(true);
    });

    it('should update lastModifiedAt when changing QuadVee mode', () => {
      const store = createTestStore();
      store.setState({ configuration: MechConfiguration.QUADVEE });

      const later = Date.now() + 1000;
      jest.spyOn(Date, 'now').mockReturnValue(later);

      store.getState().setQuadVeeMode(QuadVeeMode.VEHICLE);

      expect(store.getState().lastModifiedAt).toBe(later);

      jest.restoreAllMocks();
    });
  });
});
