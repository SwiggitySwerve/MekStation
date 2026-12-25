/**
 * BLK Export Service Tests
 *
 * Tests for exporting unit state objects to BLK (Building Block) format strings.
 * Covers vehicles, aerospace, battle armor, infantry, and protomechs.
 */

import {
  type BlkExportService,
  getBlkExportService,
} from '@/services/conversion/BlkExportService';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceEngineType } from '@/types/unit/AerospaceInterfaces';

import { createMockAerospaceState } from './BlkExportService.test-helpers';

describe('BlkExportService', () => {
  let service: BlkExportService;

  beforeEach(() => {
    service = getBlkExportService();
  });

  // ============================================================================
  // Singleton Pattern
  // ============================================================================
  // ============================================================================
  // ============================================================================
  // Vehicle Export Tests
  // ============================================================================
  // ============================================================================
  // Aerospace Export Tests
  // ============================================================================
  // ============================================================================
  // Battle Armor Export Tests
  // ============================================================================
  // ============================================================================
  // Infantry Export Tests
  // ============================================================================
  // ============================================================================
  // ProtoMech Export Tests
  // ============================================================================
  // ============================================================================
  // Tech Type Formatting Tests
  // ============================================================================
  // ============================================================================
  // Tag Formatting Tests
  // ============================================================================
  // ============================================================================
  // Round-Trip Testing
  // ============================================================================

  describe('Round-Trip Export', () => {
    it('should export a Clan aerospace fighter correctly', () => {
      const clanFighter = createMockAerospaceState({
        chassis: 'Sulla',
        model: 'Prime',
        techBase: TechBase.CLAN,
        rulesLevel: RulesLevel.STANDARD,
        engineType: EngineType.XL_CLAN,
        aerospaceEngineType: AerospaceEngineType.XL,
        doubleHeatSinks: true,
        armorType: ArmorTypeEnum.FERRO_FIBROUS_CLAN,
      });

      const result = service.export(clanFighter);

      expect(result.success).toBe(true);
      expect(result.content).toContain('<UnitType>\nAero\n</UnitType>');
      expect(result.content).toContain('<Name>\nSulla\n</Name>');
      expect(result.content).toContain('<Model>\nPrime\n</Model>');
      expect(result.content).toContain('<type>\nClan Level 2\n</type>');
      expect(result.content).toContain('<engine_type>\n2\n</engine_type>');
      expect(result.content).toContain('<clan_engine>\ntrue\n</clan_engine>');
      expect(result.content).toContain('<armor_type>\n19\n</armor_type>');
      expect(result.content).toContain('<armor_tech>\n2\n</armor_tech>');
    });
  });
});
