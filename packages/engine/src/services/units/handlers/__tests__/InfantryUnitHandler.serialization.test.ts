/**
 * InfantryUnitHandler Tests
 *
 * Comprehensive tests for Infantry BLK parsing, validation, calculations, and serialization
 */

import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  InfantryUnitHandler,
  createInfantryHandler,
} from '../InfantryUnitHandler';
// ============================================================================
import { createMockBlkDocument } from './InfantryUnitHandler.test-helpers';

describe('InfantryUnitHandler', () => {
  let handler: InfantryUnitHandler;

  beforeEach(() => {
    handler = createInfantryHandler();
  });

  // ==========================================================================
  // Constructor and Properties
  // ==========================================================================

  describe('serialize', () => {
    it('should serialize successfully', () => {
      const doc = createMockBlkDocument();
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const serializeResult = handler.serialize(parseResult.data!.unit);
      expect(serializeResult.success).toBe(true);
      expect(serializeResult.data?.serialized).toBeDefined();
    });

    it('should include unit type in serialized output', () => {
      const doc = createMockBlkDocument();
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const serializeResult = handler.serialize(parseResult.data!.unit);
      expect(serializeResult.data?.serialized?.unitType).toBe(
        UnitType.INFANTRY,
      );
    });

    it('should include configuration (motion type) in serialized output', () => {
      const doc = createMockBlkDocument({ motionType: 'Jump', jumpingMP: 3 });
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const serializeResult = handler.serialize(parseResult.data!.unit);
      expect(serializeResult.data?.serialized?.configuration).toBe(
        SquadMotionType.JUMP,
      );
    });

    it('should include chassis and model', () => {
      const doc = createMockBlkDocument({
        name: 'Test Platoon',
        model: 'Alpha',
      });
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const serializeResult = handler.serialize(parseResult.data!.unit);
      expect(serializeResult.data?.serialized?.chassis).toBe('Test Platoon');
      expect(serializeResult.data?.serialized?.model).toBe('Alpha');
    });
  });

  // ==========================================================================
  // Factory Function
  // ==========================================================================

  describe('createInfantryHandler', () => {
    it('should create an InfantryUnitHandler instance', () => {
      const newHandler = createInfantryHandler();
      expect(newHandler).toBeInstanceOf(InfantryUnitHandler);
    });

    it('should create independent instances', () => {
      const handler1 = createInfantryHandler();
      const handler2 = createInfantryHandler();
      expect(handler1).not.toBe(handler2);
    });

    it('should have correct unit type', () => {
      const newHandler = createInfantryHandler();
      expect(newHandler.unitType).toBe(UnitType.INFANTRY);
    });
  });
});
