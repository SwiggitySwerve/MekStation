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

  describe('category helpers', () => {
    it.each([
      [CampaignPersonnelRole.PILOT, 'combat'],
      [CampaignPersonnelRole.LAM_PILOT, 'combat'],
      [CampaignPersonnelRole.AEROSPACE_PILOT, 'combat'],
      [CampaignPersonnelRole.VEHICLE_DRIVER, 'combat'],
      [CampaignPersonnelRole.SOLDIER, 'combat'],
      [CampaignPersonnelRole.TECH, 'support'],
      [CampaignPersonnelRole.DOCTOR, 'support'],
      [CampaignPersonnelRole.MEDIC, 'support'],
      [CampaignPersonnelRole.ADMIN_COMMAND, 'support'],
      [CampaignPersonnelRole.DEPENDENT, 'civilian'],
      [CampaignPersonnelRole.CIVILIAN_OTHER, 'civilian'],
      [CampaignPersonnelRole.MERCHANT, 'civilian'],
      [CampaignPersonnelRole.TEACHER, 'civilian'],
    ])('should treat %s as %s', (role, category) => {
      expect(getRoleCategory(role)).toBe(category);
      expect(isCombatRole(role)).toBe(category === 'combat');
      expect(isSupportRole(role)).toBe(category === 'support');
      expect(isCivilianRole(role)).toBe(category === 'civilian');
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
