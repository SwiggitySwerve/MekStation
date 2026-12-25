/**
 * SmallCraftUnitHandler Tests
 *
 * Tests for Small Craft BLK parsing and validation
 */

import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';

import {
  type SmallCraftUnitHandler,
  createSmallCraftHandler,
} from '../SmallCraftUnitHandler';
// ============================================================================
import {
  createMockBlkDocument,
  createSpheroidSmallCraft,
} from './SmallCraftUnitHandler.test-helpers';

describe('SmallCraftUnitHandler', () => {
  let handler: SmallCraftUnitHandler;

  beforeEach(() => {
    handler = createSmallCraftHandler();
  });

  describe('serialization', () => {
    it('should serialize Small Craft', () => {
      const doc = createMockBlkDocument();
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const serializeResult = handler.serialize(parseResult.data!.unit);
      expect(serializeResult.success).toBe(true);
      expect(serializeResult.data?.serialized?.chassis).toBe('K-1');
    });

    it('should serialize with motion type configuration', () => {
      const aerodyneDoc = createMockBlkDocument();
      const spheroidDoc = createSpheroidSmallCraft();

      const aerodyneResult = handler.parse(aerodyneDoc);
      const spheroidResult = handler.parse(spheroidDoc);

      const aerodyneSerialized = handler.serialize(aerodyneResult.data!.unit);
      const spheroidSerialized = handler.serialize(spheroidResult.data!.unit);

      expect(aerodyneSerialized.data?.serialized?.configuration).toBe(
        String(AerospaceMotionType.AERODYNE),
      );
      expect(spheroidSerialized.data?.serialized?.configuration).toBe(
        String(AerospaceMotionType.SPHEROID),
      );
    });
  });
});
