/**
 * Equipment ID Normalization Tests
 * normalizeEquipmentId over alias, mapping, case and suffix spellings and the EC findings.
 */

import {
  normalizeEquipmentId,
  resolveEquipmentBV,
  resetCatalogCache,
} from '@/utils/construction/equipmentBVResolver';

describe('normalizeEquipmentId', () => {
  beforeEach(() => {
    resetCatalogCache();
  });

  describe('Stage 1: DIRECT_ALIAS_MAP resolution', () => {
    it('should resolve MegaMek crit name CLERMediumLaser to clan-er-medium-laser', () => {
      const result = normalizeEquipmentId('CLERMediumLaser');
      expect(result).toBe('clan-er-medium-laser');
    });

    it('should resolve ultra-ac-10 to uac-10 via DIRECT_ALIAS_MAP', () => {
      const result = normalizeEquipmentId('ultra-ac-10');
      expect(result).toBe('uac-10');
    });

    it('should resolve rotary-ac-5 to rac-5 via DIRECT_ALIAS_MAP', () => {
      const result = normalizeEquipmentId('rotary-ac-5');
      expect(result).toBe('rac-5');
    });

    it('should resolve heavy-medium-laser to medium-heavy-laser via DIRECT_ALIAS_MAP', () => {
      const result = normalizeEquipmentId('heavy-medium-laser');
      expect(result).toBe('medium-heavy-laser');
    });
  });

  describe('Stage 2: name-mappings resolution', () => {
    it('should resolve display name "ER Large Laser" to er-large-laser', () => {
      const result = normalizeEquipmentId('ER Large Laser');
      expect(result).toBe('er-large-laser');
    });

    it('should resolve display name "Medium Pulse Laser" to medium-pulse-laser', () => {
      const result = normalizeEquipmentId('Medium Pulse Laser');
      expect(result).toBe('medium-pulse-laser');
    });

    it('should resolve MegaMek name ISMediumLaser to medium-laser', () => {
      const result = normalizeEquipmentId('ISMediumLaser');
      expect(result).toBe('medium-laser');
    });

    it('should resolve MegaMek name CLERPPC to clan-er-ppc', () => {
      const result = normalizeEquipmentId('CLERPPC');
      expect(result).toBe('clan-er-ppc');
    });
  });

  describe('Stage 3: lowercase + normalize', () => {
    it('should handle case-insensitive resolution for ER-LARGE-LASER', () => {
      const result = normalizeEquipmentId('ER-LARGE-LASER');
      expect(result).toBe('er-large-laser');
    });
  });

  it('should normalize ClanERMediumLaser to lowercase concatenated form', () => {
    const result = normalizeEquipmentId('ClanERMediumLaser');
    expect(result).toBe('clanermediumlaser');
  });

  describe('Stage 5: suffix stripping', () => {
    it('should strip numeric suffix from medium-laser-1', () => {
      const result = normalizeEquipmentId('medium-laser-1');
      expect(result).toBe('medium-laser');
    });

    it('should strip numeric prefix from 1-ismrm40', () => {
      const result = normalizeEquipmentId('1-ismrm40');
      expect(result).toBe('mrm-40');
    });

    it('should handle (R) rear-mount suffix in medium-laser-(r)', () => {
      const result = normalizeEquipmentId('medium-laser-(r)');
      // (r) is not stripped by normalization.
      expect(result).toBe('medium-laser-(r)');
    });
  });

  describe('EC-14: ISEnhancedERPPC resolution', () => {
    it('should normalize ISEnhancedERPPC to lowercase concatenated form (requires name-mapping)', () => {
      const result = normalizeEquipmentId('ISEnhancedERPPC');
      expect(result).toBe('isenhancederppc');
    });

    it('should resolve iseherppc to enhanced-er-ppc via DIRECT_ALIAS_MAP', () => {
      const result = normalizeEquipmentId('iseherppc');
      expect(result).toBe('enhanced-er-ppc');
    });

    it('should resolve enhanced-ppc to enhanced-er-ppc via DIRECT_ALIAS_MAP', () => {
      const result = normalizeEquipmentId('enhanced-ppc');
      expect(result).toBe('enhanced-er-ppc');
    });
  });

  describe('EC-33: Torpedo weapon resolution', () => {
    it.each([
      ['lrt-10', 'lrm-10'],
      ['lrt-20', 'lrm-20'],
      ['srt-6', 'srm-6'],
      ['clan-lrt-15', 'clan-lrm-15'],
      ['clan-srt-4', 'clan-srm-4'],
    ])('should resolve %s to %s via DIRECT_ALIAS_MAP', (input, id) => {
      expect(normalizeEquipmentId(input)).toBe(id);
    });
  });

  describe('EC-6: IS vs Clan disambiguation', () => {
    it('should resolve er-medium-laser to IS variant (er-medium-laser)', () => {
      const result = normalizeEquipmentId('er-medium-laser');
      expect(result).toBe('er-medium-laser');
    });

    it('should resolve clan-er-medium-laser to Clan variant', () => {
      const result = normalizeEquipmentId('clan-er-medium-laser');
      expect(result).toBe('clan-er-medium-laser');
    });

    it('should resolve clan-lrm-10 to Clan variant', () => {
      const result = normalizeEquipmentId('clan-lrm-10');
      expect(result).toBe('clan-lrm-10');
    });

    it('should resolve lrm-10 to IS variant', () => {
      const result = normalizeEquipmentId('lrm-10');
      expect(result).toBe('lrm-10');
    });
  });

  describe('Edge cases', () => {
    it('should handle whitespace-only input', () => {
      const result = normalizeEquipmentId('   ');
      expect(result).toBe('');
    });

    it('should handle unmapped MegaMek ID gracefully', () => {
      const result = normalizeEquipmentId('ISFakeWeapon123');
      // Should return lowercase normalized form
      expect(result).toBe('isfakeweapon123');
    });
  });

  describe('Integration with resolveEquipmentBV', () => {
    it('should resolve ISERLargeLaser to valid BV and heat', () => {
      const result = resolveEquipmentBV('ISERLargeLaser');
      expect(result.resolved).toBe(true);
      expect(result.battleValue).toBeGreaterThan(0);
      expect(result.heat).toBeGreaterThan(0);
    });

    it('should resolve ultra-ac-10 to valid BV and heat', () => {
      const result = resolveEquipmentBV('ultra-ac-10');
      expect(result.resolved).toBe(true);
      expect(result.battleValue).toBeGreaterThan(0);
      expect(result.heat).toBeGreaterThan(0);
    });

    it('should resolve lrt-10 to LRM-equivalent BV and heat', () => {
      const lrtResult = resolveEquipmentBV('lrt-10');
      const lrmResult = resolveEquipmentBV('lrm-10');
      expect(lrtResult.resolved).toBe(true);
      expect(lrmResult.resolved).toBe(true);
      expect(lrtResult.battleValue).toBe(lrmResult.battleValue);
      expect(lrtResult.heat).toBe(lrmResult.heat);
    });

    it('should resolve ISChaffPod to Chaff Pod defensive equipment BV', () => {
      const result = resolveEquipmentBV('ISChaffPod');
      expect(result.resolved).toBe(true);
      expect(result.battleValue).toBe(19);
    });

    it('should resolve Vehicular Grenade Launcher to weapon BV', () => {
      const result = resolveEquipmentBV('ISVehicularGrenadeLauncher');
      expect(result.resolved).toBe(true);
      expect(result.battleValue).toBe(15);
      expect(result.heat).toBe(1);
    });

    it('should return resolved=false for unknown equipment', () => {
      const result = resolveEquipmentBV('unknown-weapon-xyz');
      expect(result.resolved).toBe(false);
      expect(result.battleValue).toBe(0);
      expect(result.heat).toBe(0);
    });
  });

  describe('Normalization pipeline completeness', () => {
    it.each([
      ['ac20', 'ac-20'],
      ['lrm15', 'lrm-15'],
      ['srm6', 'srm-6'],
      ['clan-ultra-ac-20', 'clan-uac-20'],
      ['lbxac10', 'lb-10-x-ac'],
      ['streaksrm4', 'streak-srm-4'],
    ])('should resolve %s to %s', (input, id) => {
      expect(normalizeEquipmentId(input)).toBe(id);
    });
  });
});
