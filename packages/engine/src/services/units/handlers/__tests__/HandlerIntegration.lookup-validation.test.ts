/**
 * Handler Integration Tests
 *
 * Tests the full handler registration and parsing flow across all unit types.
 * Validates that all 13 handlers work correctly with the UnitTypeRegistry.
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md
 */

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { UnitTypeRegistry, getUnitTypeRegistry } from '../../UnitTypeRegistry';
import {
  initializeUnitTypeHandlers,
  resetHandlerInitialization,
} from '../initializeHandlers';
// ============================================================================
// Test Setup
// ============================================================================
import {
  UNRESOLVED_COMBAT_VEHICLE_WEIGHT,
  createVehicleDocument,
  createVTOLDocument,
  createAerospaceDocument,
  createBattleArmorDocument,
  createDropShipDocument,
  createDocumentForUnitType,
  NATIVE_WEIGHT_CASES_BY_UNIT_TYPE,
  parseNativeBlkDocument,
} from './HandlerIntegration.test-helpers';

type ExpectedWeightOutcome =
  | { readonly kind: 'complete'; readonly weight: number }
  | { readonly kind: 'refused'; readonly pattern: RegExp };

// Per-family expectations for the nominal synthetic documents in
// HandlerIntegration.test-helpers.ts (which omit <UnitType> rawTags and
// therefore exercise each handler's non-native calculateTypeSpecificWeight path).
const EXPECTED_SYNTHETIC_WEIGHT_BY_UNIT_TYPE: Partial<
  Record<UnitType, ExpectedWeightOutcome>
> = {
  [UnitType.VEHICLE]: {
    kind: 'refused',
    pattern: UNRESOLVED_COMBAT_VEHICLE_WEIGHT,
  },
  [UnitType.VTOL]: {
    kind: 'refused',
    pattern: UNRESOLVED_COMBAT_VEHICLE_WEIGHT,
  },
  [UnitType.SUPPORT_VEHICLE]: { kind: 'complete', weight: 2.5 },
  [UnitType.AEROSPACE]: { kind: 'complete', weight: 41.25 },
  [UnitType.CONVENTIONAL_FIGHTER]: { kind: 'complete', weight: 25.975 },
  [UnitType.SMALL_CRAFT]: { kind: 'complete', weight: 150 },
  // Pinned MegaMek 48fcb2f64a1b TestBattleArmor.java:1293-1314:
  // Clan Heavy biped (550kg) + Jump 3 (225kg) + 10 pts Standard Basic armor (250kg) = 1025kg * 5 = 5.125t.
  [UnitType.BATTLE_ARMOR]: { kind: 'complete', weight: 5.125 },
  // Pinned MegaMek 48fcb2f64a1b TestInfantry.java:550-553: ceil(28 * 0.085, 0.5) = 2.5t.
  [UnitType.INFANTRY]: { kind: 'complete', weight: 2.5 },
  // Pinned MegaMek 48fcb2f64a1b TestProtoMek.java:170-173: single-unit construction mass (independent of pointsize).
  [UnitType.PROTOMECH]: { kind: 'complete', weight: 3.85 },
  [UnitType.DROPSHIP]: { kind: 'complete', weight: 3500 },
  [UnitType.WARSHIP]: { kind: 'complete', weight: 760000 },
  [UnitType.JUMPSHIP]: { kind: 'complete', weight: 152000 },
  [UnitType.SPACE_STATION]: { kind: 'complete', weight: 50000 },
};

// Per-family expectations for real pinned mm-data@50f7efef0 native BLK sources
// parsed via BlkParserService -> UnitTypeRegistry -> handler.calculateWeight.
const EXPECTED_NATIVE_WEIGHT_BY_UNIT_TYPE: Partial<
  Record<
    UnitType,
    ExpectedWeightOutcome & { readonly parsedTotalWeight?: number }
  >
> = {
  [UnitType.VEHICLE]: {
    kind: 'refused',
    pattern: UNRESOLVED_COMBAT_VEHICLE_WEIGHT,
    parsedTotalWeight: 45,
  },
  [UnitType.VTOL]: {
    kind: 'refused',
    pattern: UNRESOLVED_COMBAT_VEHICLE_WEIGHT,
    parsedTotalWeight: 21,
  },
  [UnitType.SUPPORT_VEHICLE]: { kind: 'complete', weight: 0.246 },
  [UnitType.AEROSPACE]: { kind: 'complete', weight: 44.5 },
  [UnitType.CONVENTIONAL_FIGHTER]: { kind: 'complete', weight: 20 },
  [UnitType.SMALL_CRAFT]: { kind: 'complete', weight: 2.98 },
  [UnitType.BATTLE_ARMOR]: { kind: 'complete', weight: 2.56 },
  [UnitType.INFANTRY]: { kind: 'complete', weight: 20 },
  [UnitType.PROTOMECH]: { kind: 'complete', weight: 14.1 },
  [UnitType.DROPSHIP]: { kind: 'complete', weight: 3967.5 },
  [UnitType.WARSHIP]: { kind: 'complete', weight: 669998 },
  [UnitType.JUMPSHIP]: { kind: 'complete', weight: 90000 },
  [UnitType.SPACE_STATION]: { kind: 'complete', weight: 2476 },
};

describe('Handler Integration', () => {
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

  // ==========================================================================
  // Handler Registration Tests
  // ==========================================================================

  describe('handler lookup by document', () => {
    beforeEach(() => {
      initializeUnitTypeHandlers();
    });

    it('should find handler for Tank document', () => {
      const registry = getUnitTypeRegistry();
      const doc = createVehicleDocument();

      const handler = registry.getHandlerForDocument(doc);

      expect(handler).toBeDefined();
      expect(handler?.unitType).toBe(UnitType.VEHICLE);
    });

    it('should find handler for VTOL document', () => {
      const registry = getUnitTypeRegistry();
      const doc = createVTOLDocument();

      const handler = registry.getHandlerForDocument(doc);

      expect(handler).toBeDefined();
      expect(handler?.unitType).toBe(UnitType.VTOL);
    });

    it('should find handler for Aero document', () => {
      const registry = getUnitTypeRegistry();
      const doc = createAerospaceDocument();

      const handler = registry.getHandlerForDocument(doc);

      expect(handler).toBeDefined();
      expect(handler?.unitType).toBe(UnitType.AEROSPACE);
    });

    it('should find handler for BattleArmor document', () => {
      const registry = getUnitTypeRegistry();
      const doc = createBattleArmorDocument();

      const handler = registry.getHandlerForDocument(doc);

      expect(handler).toBeDefined();
      expect(handler?.unitType).toBe(UnitType.BATTLE_ARMOR);
    });
  });

  // ==========================================================================
  // Validation Tests
  // ==========================================================================

  describe('handler validation', () => {
    beforeEach(() => {
      initializeUnitTypeHandlers();
    });

    it('should validate parsed Vehicle unit', () => {
      const registry = getUnitTypeRegistry();
      const handler = registry.getHandler(UnitType.VEHICLE);
      const doc = createVehicleDocument();

      const parseResult = handler!.parse(doc);
      expect(parseResult.success).toBe(true);

      const validationResult = handler!.validate(parseResult.data!.unit);
      expect(validationResult.isValid).toBe(true);
    });

    it('should validate parsed Aerospace unit', () => {
      const registry = getUnitTypeRegistry();
      const handler = registry.getHandler(UnitType.AEROSPACE);
      const doc = createAerospaceDocument();

      const parseResult = handler!.parse(doc);
      expect(parseResult.success).toBe(true);

      const validationResult = handler!.validate(parseResult.data!.unit);
      expect(validationResult.isValid).toBe(true);
    });

    it('should validate parsed DropShip unit', () => {
      const registry = getUnitTypeRegistry();
      const handler = registry.getHandler(UnitType.DROPSHIP);
      const doc = createDropShipDocument();

      const parseResult = handler!.parse(doc);
      expect(parseResult.success).toBe(true);

      const validationResult = handler!.validate(parseResult.data!.unit);
      expect(validationResult.isValid).toBe(true);
    });

    it('should validate parsed Battle Armor unit', () => {
      const registry = getUnitTypeRegistry();
      const handler = registry.getHandler(UnitType.BATTLE_ARMOR);
      const doc = createBattleArmorDocument();

      const parseResult = handler!.parse(doc);
      expect(parseResult.success).toBe(true);

      const validationResult = handler!.validate(parseResult.data!.unit);
      expect(validationResult.isValid).toBe(true);
      expect(validationResult.errors).toEqual([]);
    });
  });

  // ==========================================================================
  // Calculation Tests
  // ==========================================================================

  describe('handler calculations', () => {
    beforeEach(() => {
      initializeUnitTypeHandlers();
    });

    it('should calculate weight for all unit types', () => {
      const registry = getUnitTypeRegistry();
      const registeredTypes = registry.getRegisteredTypes();

      expect(new Set(registeredTypes)).toEqual(
        new Set(Object.keys(EXPECTED_SYNTHETIC_WEIGHT_BY_UNIT_TYPE)),
      );

      for (const unitType of registeredTypes) {
        const handler = registry.getHandler(unitType);
        expect(handler).toBeDefined();

        const expected = EXPECTED_SYNTHETIC_WEIGHT_BY_UNIT_TYPE[unitType];
        expect(expected).toBeDefined();

        const doc = createDocumentForUnitType(unitType);
        const parseResult = handler!.parse(doc);
        expect(parseResult.success).toBe(true);
        expect(parseResult.data?.unit).toBeDefined();

        const unit = parseResult.data!.unit;
        if (expected!.kind === 'refused') {
          expect(() => handler!.calculateWeight(unit)).toThrow(
            expected!.pattern,
          );
          continue;
        }

        const weight = handler!.calculateWeight(unit);
        expect(Number.isFinite(weight)).toBe(true);
        expect(weight).toBeCloseTo(expected!.weight, 6);
      }
    });

    it('should calculate real pinned native construction weight across all registered unit families', () => {
      const registry = getUnitTypeRegistry();
      const registeredTypes = registry.getRegisteredTypes();

      expect(new Set(registeredTypes)).toEqual(
        new Set(Object.keys(NATIVE_WEIGHT_CASES_BY_UNIT_TYPE)),
      );
      expect(new Set(registeredTypes)).toEqual(
        new Set(Object.keys(EXPECTED_NATIVE_WEIGHT_BY_UNIT_TYPE)),
      );

      for (const unitType of registeredTypes) {
        const fixtureCase = NATIVE_WEIGHT_CASES_BY_UNIT_TYPE[unitType]!;
        const expected = EXPECTED_NATIVE_WEIGHT_BY_UNIT_TYPE[unitType]!;
        const doc = parseNativeBlkDocument(fixtureCase.completeBlk);

        const handler = registry.getHandlerForDocument(doc);
        expect(handler).toBeDefined();
        expect(handler?.unitType).toBe(unitType);

        const parseResult = handler!.parse(doc);
        expect(parseResult.success).toBe(true);
        expect(parseResult.data?.unit).toBeDefined();

        const unit = parseResult.data!.unit;
        if (expected.kind === 'refused') {
          expect(unit.totalWeight).toBe(expected.parsedTotalWeight);
          expect(() => handler!.calculateWeight(unit)).toThrow(
            expected.pattern,
          );
          continue;
        }

        const weight = handler!.calculateWeight(unit);
        expect(Number.isFinite(weight)).toBe(true);
        expect(weight).toBeCloseTo(expected.weight, 6);
      }

      // Prove families whose canonical sample happens to match design tonnage
      // still compute native construction mass rather than echoing unit.tonnage.
      const convHandler = registry.getHandler(UnitType.CONVENTIONAL_FIGHTER)!;
      const convEdited = convHandler.parse(
        parseNativeBlkDocument(
          NATIVE_WEIGHT_CASES_BY_UNIT_TYPE[
            UnitType.CONVENTIONAL_FIGHTER
          ]!.completeBlk.replace(
            '<fuel>\n320\n</fuel>',
            '<fuel>\n160\n</fuel>',
          ),
        ),
      );
      expect(convEdited.success).toBe(true);
      expect(convHandler.calculateWeight(convEdited.data!.unit)).toBe(19);

      const jumpHandler = registry.getHandler(UnitType.JUMPSHIP)!;
      const jumpEdited = jumpHandler.parse(
        parseNativeBlkDocument(
          NATIVE_WEIGHT_CASES_BY_UNIT_TYPE[
            UnitType.JUMPSHIP
          ]!.completeBlk.replace(
            /<fuel>\s*\d+\s*<\/fuel>/i,
            '<fuel>\n0\n</fuel>',
          ),
        ),
      );
      expect(jumpEdited.success).toBe(true);
      expect(jumpHandler.calculateWeight(jumpEdited.data!.unit)).toBe(89953);
    });

    it('should refuse unavailable construction weight with narrow evidence-backed errors across all registered unit families', () => {
      const registry = getUnitTypeRegistry();
      const registeredTypes = registry.getRegisteredTypes();

      expect(new Set(registeredTypes)).toEqual(
        new Set(Object.keys(NATIVE_WEIGHT_CASES_BY_UNIT_TYPE)),
      );

      for (const unitType of registeredTypes) {
        const fixtureCase = NATIVE_WEIGHT_CASES_BY_UNIT_TYPE[unitType]!;
        const doc = parseNativeBlkDocument(fixtureCase.unavailableBlk);

        const handler = registry.getHandlerForDocument(doc);
        expect(handler).toBeDefined();
        expect(handler?.unitType).toBe(unitType);

        const parseResult = handler!.parse(doc);
        expect(parseResult.success).toBe(true);
        expect(parseResult.data?.unit).toBeDefined();

        expect(() => handler!.calculateWeight(parseResult.data!.unit)).toThrow(
          fixtureCase.unavailablePattern,
        );
      }
    });

    it('should calculate BV for all unit types', () => {
      const registry = getUnitTypeRegistry();

      for (const unitType of registry.getRegisteredTypes()) {
        const handler = registry.getHandler(unitType);
        const doc = createDocumentForUnitType(unitType);
        const parseResult = handler!.parse(doc);

        if (parseResult.success && parseResult.data?.unit) {
          const bv = handler!.calculateBV(parseResult.data.unit);
          expect(typeof bv).toBe('number');
          expect(bv).toBeGreaterThanOrEqual(0);
        }
      }
    });

    it('should not expose unported calculateCost on any registered unit handler', () => {
      const registry = getUnitTypeRegistry();

      for (const unitType of registry.getRegisteredTypes()) {
        const handler = registry.getHandler(unitType);
        expect('calculateCost' in handler!).toBe(false);
      }
    });
  });
});
