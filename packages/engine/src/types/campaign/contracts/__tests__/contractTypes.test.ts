/**
 * Tests for contract types, and definitions
 *
 * @module campaign/contracts/__tests__/contractTypes
 */

import {
  AtBContractType,
  CONTRACT_TYPE_DEFINITIONS,
  getContractTypesByGroup,
} from '../contractTypes';

describe('AtBContractType Enum', () => {
  it('should use lowercase with underscores for enum values', () => {
    Object.values(AtBContractType).forEach((value) => {
      expect(value).toMatch(/^[a-z_]+$/);
    });
  });
});

describe('CONTRACT_TYPE_DEFINITIONS', () => {
  it('should have an entry for every contract type', () => {
    Object.values(AtBContractType).forEach((type) => {
      expect(CONTRACT_TYPE_DEFINITIONS[type]).toBeDefined();
    });
  });

  it('should have exactly 19 definitions', () => {
    const definitions = Object.keys(CONTRACT_TYPE_DEFINITIONS);
    expect(definitions).toHaveLength(19);
  });

  it('should define all garrison types correctly', () => {
    const garrisonDef =
      CONTRACT_TYPE_DEFINITIONS[AtBContractType.GARRISON_DUTY];
    expect(garrisonDef.name).toBe('Garrison Duty');
    expect(garrisonDef.group).toBe('garrison');
    expect(garrisonDef.durationMonths).toBe(18);
  });

  it('should define cadre duty with its length', () => {
    const cadreDef = CONTRACT_TYPE_DEFINITIONS[AtBContractType.CADRE_DUTY];
    expect(cadreDef.durationMonths).toBe(12);
  });

  it('should define security duty with its length', () => {
    const securityDef =
      CONTRACT_TYPE_DEFINITIONS[AtBContractType.SECURITY_DUTY];
    expect(securityDef.durationMonths).toBe(6);
  });

  it('should define retainer with its length', () => {
    const retainerDef = CONTRACT_TYPE_DEFINITIONS[AtBContractType.RETAINER];
    expect(retainerDef.durationMonths).toBe(12);
  });

  it('should define guerrilla warfare with 24 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.GUERRILLA_WARFARE];
    expect(def.group).toBe('guerrilla');
    expect(def.durationMonths).toBe(24);
  });

  it('should define espionage with its length', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.ESPIONAGE];
    expect(def.durationMonths).toBe(12);
  });

  it('should define sabotage with 24 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.SABOTAGE];
    expect(def.durationMonths).toBe(24);
  });

  it('should define terrorism with 3 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.TERRORISM];
    expect(def.group).toBe('guerrilla');
    expect(def.durationMonths).toBe(3);
  });

  it('should define planetary assault with 9 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.PLANETARY_ASSAULT];
    expect(def.group).toBe('special');
    expect(def.durationMonths).toBe(9);
  });

  it('should define relief duty with 9 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.RELIEF_DUTY];
    expect(def.group).toBe('special');
    expect(def.durationMonths).toBe(9);
  });

  it('should define pirate hunting with 6 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.PIRATE_HUNTING];
    expect(def.group).toBe('special');
    expect(def.durationMonths).toBe(6);
  });

  it('should define mole hunting with 6 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.MOLE_HUNTING];
    expect(def.group).toBe('special');
    expect(def.durationMonths).toBe(6);
  });
});

describe('Helper Functions', () => {
  describe('getContractTypesByGroup', () => {
    it('should return 5 garrison types', () => {
      const garrison = getContractTypesByGroup('garrison');
      expect(garrison).toHaveLength(5);
      expect(garrison).toContain(AtBContractType.GARRISON_DUTY);
      expect(garrison).toContain(AtBContractType.CADRE_DUTY);
      expect(garrison).toContain(AtBContractType.SECURITY_DUTY);
      expect(garrison).toContain(AtBContractType.RIOT_DUTY);
      expect(garrison).toContain(AtBContractType.RETAINER);
    });

    it('should return 6 raid types', () => {
      const raid = getContractTypesByGroup('raid');
      expect(raid).toHaveLength(6);
      expect(raid).toContain(AtBContractType.DIVERSIONARY_RAID);
      expect(raid).toContain(AtBContractType.OBJECTIVE_RAID);
      expect(raid).toContain(AtBContractType.ASSASSINATION);
    });

    it('should return 4 guerrilla types', () => {
      const guerrilla = getContractTypesByGroup('guerrilla');
      expect(guerrilla).toHaveLength(4);
      expect(guerrilla).toContain(AtBContractType.GUERRILLA_WARFARE);
      expect(guerrilla).toContain(AtBContractType.ESPIONAGE);
      expect(guerrilla).toContain(AtBContractType.SABOTAGE);
      expect(guerrilla).toContain(AtBContractType.TERRORISM);
    });

    it('should return 4 special types', () => {
      const special = getContractTypesByGroup('special');
      expect(special).toHaveLength(4);
      expect(special).toContain(AtBContractType.PLANETARY_ASSAULT);
      expect(special).toContain(AtBContractType.RELIEF_DUTY);
      expect(special).toContain(AtBContractType.PIRATE_HUNTING);
      expect(special).toContain(AtBContractType.MOLE_HUNTING);
    });
  });
});
