/**
 * CampaignPersonnelRole enum expansion tests
 * Verifies 45 role values with category helpers
 */

import {
  CampaignPersonnelRole,
  getRoleCategory,
  isCombatRole,
  isSupportRole,
  isCivilianRole,
} from './CampaignPersonnelRole';

describe('CampaignPersonnelRole Enum Expansion', () => {
  describe('Enum Values Count', () => {
    it('should have exactly 48 role values', () => {
      const roleValues = Object.values(CampaignPersonnelRole);
      expect(roleValues).toHaveLength(48);
    });

    it('should include all original 10 roles', () => {
      const originalRoles = [
        CampaignPersonnelRole.PILOT,
        CampaignPersonnelRole.AEROSPACE_PILOT,
        CampaignPersonnelRole.VEHICLE_DRIVER,
        CampaignPersonnelRole.TECH,
        CampaignPersonnelRole.DOCTOR,
        CampaignPersonnelRole.ADMIN,
        CampaignPersonnelRole.MEDIC,
        CampaignPersonnelRole.SUPPORT,
        CampaignPersonnelRole.SOLDIER,
        CampaignPersonnelRole.UNASSIGNED,
      ];

      originalRoles.forEach((role) => {
        expect(Object.values(CampaignPersonnelRole)).toContain(role);
      });
    });

    it('should preserve original role string values', () => {
      expect(CampaignPersonnelRole.PILOT).toBe('Pilot');
      expect(CampaignPersonnelRole.AEROSPACE_PILOT).toBe('Aerospace Pilot');
      expect(CampaignPersonnelRole.VEHICLE_DRIVER).toBe('Vehicle Driver');
      expect(CampaignPersonnelRole.TECH).toBe('Technician');
      expect(CampaignPersonnelRole.DOCTOR).toBe('Doctor');
      expect(CampaignPersonnelRole.ADMIN).toBe('Administrator');
      expect(CampaignPersonnelRole.MEDIC).toBe('Medic');
      expect(CampaignPersonnelRole.SUPPORT).toBe('Support Staff');
      expect(CampaignPersonnelRole.SOLDIER).toBe('Soldier');
      expect(CampaignPersonnelRole.UNASSIGNED).toBe('Unassigned');
    });
  });

  describe('getRoleCategory()', () => {
    it('should return combat for PILOT', () => {
      expect(getRoleCategory(CampaignPersonnelRole.PILOT)).toBe('combat');
    });

    it('should return combat for all combat roles', () => {
      const combatRoles = [
        CampaignPersonnelRole.PILOT,
        CampaignPersonnelRole.LAM_PILOT,
        CampaignPersonnelRole.AEROSPACE_PILOT,
        CampaignPersonnelRole.VEHICLE_DRIVER,
        CampaignPersonnelRole.SOLDIER,
      ];

      combatRoles.forEach((role) => {
        expect(getRoleCategory(role)).toBe('combat');
      });
    });

    it('should return support for TECH', () => {
      expect(getRoleCategory(CampaignPersonnelRole.TECH)).toBe('support');
    });

    it('should return support for all support roles', () => {
      const supportRoles = [
        CampaignPersonnelRole.TECH,
        CampaignPersonnelRole.DOCTOR,
        CampaignPersonnelRole.MEDIC,
        CampaignPersonnelRole.ADMIN_COMMAND,
      ];

      supportRoles.forEach((role) => {
        expect(getRoleCategory(role)).toBe('support');
      });
    });

    it('should return civilian for DEPENDENT', () => {
      expect(getRoleCategory(CampaignPersonnelRole.DEPENDENT)).toBe('civilian');
    });

    it('should return civilian for all civilian roles', () => {
      const civilianRoles = [
        CampaignPersonnelRole.DEPENDENT,
        CampaignPersonnelRole.CIVILIAN_OTHER,
        CampaignPersonnelRole.MERCHANT,
        CampaignPersonnelRole.TEACHER,
      ];

      civilianRoles.forEach((role) => {
        expect(getRoleCategory(role)).toBe('civilian');
      });
    });
  });

  describe('isCombatRole()', () => {
    it('should return true for PILOT', () => {
      expect(isCombatRole(CampaignPersonnelRole.PILOT)).toBe(true);
    });

    it('should return true for all combat roles', () => {
      const combatRoles = [
        CampaignPersonnelRole.PILOT,
        CampaignPersonnelRole.LAM_PILOT,
        CampaignPersonnelRole.AEROSPACE_PILOT,
        CampaignPersonnelRole.SOLDIER,
      ];

      combatRoles.forEach((role) => {
        expect(isCombatRole(role)).toBe(true);
      });
    });

    it('should return false for TECH', () => {
      expect(isCombatRole(CampaignPersonnelRole.TECH)).toBe(false);
    });

    it('should return false for DEPENDENT', () => {
      expect(isCombatRole(CampaignPersonnelRole.DEPENDENT)).toBe(false);
    });
  });

  describe('isSupportRole()', () => {
    it('should return true for TECH', () => {
      expect(isSupportRole(CampaignPersonnelRole.TECH)).toBe(true);
    });

    it('should return true for all support roles', () => {
      const supportRoles = [
        CampaignPersonnelRole.TECH,
        CampaignPersonnelRole.DOCTOR,
        CampaignPersonnelRole.MEDIC,
        CampaignPersonnelRole.ADMIN_COMMAND,
      ];

      supportRoles.forEach((role) => {
        expect(isSupportRole(role)).toBe(true);
      });
    });

    it('should return false for PILOT', () => {
      expect(isSupportRole(CampaignPersonnelRole.PILOT)).toBe(false);
    });

    it('should return false for DEPENDENT', () => {
      expect(isSupportRole(CampaignPersonnelRole.DEPENDENT)).toBe(false);
    });
  });

  describe('isCivilianRole()', () => {
    it('should return true for DEPENDENT', () => {
      expect(isCivilianRole(CampaignPersonnelRole.DEPENDENT)).toBe(true);
    });

    it('should return true for all civilian roles', () => {
      const civilianRoles = [
        CampaignPersonnelRole.DEPENDENT,
        CampaignPersonnelRole.CIVILIAN_OTHER,
        CampaignPersonnelRole.MERCHANT,
        CampaignPersonnelRole.TEACHER,
      ];

      civilianRoles.forEach((role) => {
        expect(isCivilianRole(role)).toBe(true);
      });
    });

    it('should return false for PILOT', () => {
      expect(isCivilianRole(CampaignPersonnelRole.PILOT)).toBe(false);
    });

    it('should return false for TECH', () => {
      expect(isCivilianRole(CampaignPersonnelRole.TECH)).toBe(false);
    });
  });

  describe('role category sets', () => {
    const roles = Object.values(CampaignPersonnelRole);

    it('should have 14 combat roles', () => {
      expect(roles.filter(isCombatRole)).toHaveLength(14);
    });

    it('should have 12 support roles', () => {
      expect(roles.filter(isSupportRole)).toHaveLength(12);
    });

    it('should have 19 civilian roles', () => {
      expect(roles.filter(isCivilianRole)).toHaveLength(19);
    });
  });
});
