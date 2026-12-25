/**
 * DropShipUnitHandler Tests
 *
 * Tests for DropShip BLK parsing and validation
 */

import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';

import {
  type DropShipUnitHandler,
  createDropShipHandler,
} from '../DropShipUnitHandler';
// ============================================================================
import {
  createMockBlkDocument,
  createAerodyneDropShip,
} from './DropShipUnitHandler.test-helpers';

describe('DropShipUnitHandler', () => {
  let handler: DropShipUnitHandler;

  beforeEach(() => {
    handler = createDropShipHandler();
  });

  describe('serialization', () => {
    it('should serialize DropShip', () => {
      const doc = createMockBlkDocument();
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const serializeResult = handler.serialize(parseResult.data!.unit);
      expect(serializeResult.success).toBe(true);
      expect(serializeResult.data?.serialized?.chassis).toBe('Union');
    });

    it('should serialize with motion type configuration', () => {
      const spheroidDoc = createMockBlkDocument();
      const aerodyneDoc = createAerodyneDropShip();

      const spheroidResult = handler.parse(spheroidDoc);
      const aerodyneResult = handler.parse(aerodyneDoc);

      const spheroidSerialized = handler.serialize(spheroidResult.data!.unit);
      const aerodyneSerialized = handler.serialize(aerodyneResult.data!.unit);

      expect(spheroidSerialized.data?.serialized?.configuration).toBe(
        AerospaceMotionType.SPHEROID,
      );
      expect(aerodyneSerialized.data?.serialized?.configuration).toBe(
        AerospaceMotionType.AERODYNE,
      );
    });
  });
});
