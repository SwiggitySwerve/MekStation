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
  it('should have exactly 19 contract types', () => {
    const types = Object.values(AtBContractType);
    expect(types).toHaveLength(19);
  });

  it('should have 5 garrison types', () => {
    const garrisonTypes = [
      AtBContractType.GARRISON_DUTY,
      AtBContractType.CADRE_DUTY,
      AtBContractType.SECURITY_DUTY,
      AtBContractType.RIOT_DUTY,
      AtBContractType.RETAINER,
    ];
    expect(garrisonTypes).toHaveLength(5);
    garrisonTypes.forEach((type) => {
      expect(Object.values(AtBContractType)).toContain(type);
    });
  });

  it('should have 6 raid types', () => {
    const raidTypes = [
      AtBContractType.DIVERSIONARY_RAID,
      AtBContractType.OBJECTIVE_RAID,
      AtBContractType.RECON_RAID,
      AtBContractType.EXTRACTION_RAID,
      AtBContractType.ASSASSINATION,
      AtBContractType.OBSERVATION_RAID,
    ];
    expect(raidTypes).toHaveLength(6);
    raidTypes.forEach((type) => {
      expect(Object.values(AtBContractType)).toContain(type);
    });
  });

  it('should have 4 guerrilla types including terrorism', () => {
    const guerrillaTypes = [
      AtBContractType.GUERRILLA_WARFARE,
      AtBContractType.ESPIONAGE,
      AtBContractType.SABOTAGE,
      AtBContractType.TERRORISM,
    ];
    expect(guerrillaTypes).toHaveLength(4);
    guerrillaTypes.forEach((type) => {
      expect(Object.values(AtBContractType)).toContain(type);
    });
  });

  it('should have 4 special types', () => {
    const specialTypes = [
      AtBContractType.PLANETARY_ASSAULT,
      AtBContractType.RELIEF_DUTY,
      AtBContractType.PIRATE_HUNTING,
      AtBContractType.MOLE_HUNTING,
    ];
    expect(specialTypes).toHaveLength(4);
    specialTypes.forEach((type) => {
      expect(Object.values(AtBContractType)).toContain(type);
    });
  });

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
    expect(garrisonDef.opsTempo.min).toBe(1.0);
    expect(garrisonDef.opsTempo.max).toBe(1.0);
  });

  it('should define cadre duty with 0.8 ops tempo', () => {
    const cadreDef = CONTRACT_TYPE_DEFINITIONS[AtBContractType.CADRE_DUTY];
    expect(cadreDef.opsTempo.min).toBe(0.8);
    expect(cadreDef.opsTempo.max).toBe(0.8);
    expect(cadreDef.durationMonths).toBe(12);
  });

  it('should define security duty with 1.2 ops tempo', () => {
    const securityDef =
      CONTRACT_TYPE_DEFINITIONS[AtBContractType.SECURITY_DUTY];
    expect(securityDef.opsTempo.min).toBe(1.2);
    expect(securityDef.opsTempo.max).toBe(1.2);
    expect(securityDef.durationMonths).toBe(6);
  });

  it('should define retainer with 1.3 ops tempo', () => {
    const retainerDef = CONTRACT_TYPE_DEFINITIONS[AtBContractType.RETAINER];
    expect(retainerDef.opsTempo.min).toBe(1.3);
    expect(retainerDef.opsTempo.max).toBe(1.3);
    expect(retainerDef.durationMonths).toBe(12);
  });

  it('should define raid types with 3-month duration', () => {
    const raidTypes = [
      AtBContractType.DIVERSIONARY_RAID,
      AtBContractType.OBJECTIVE_RAID,
      AtBContractType.RECON_RAID,
      AtBContractType.EXTRACTION_RAID,
      AtBContractType.ASSASSINATION,
      AtBContractType.OBSERVATION_RAID,
    ];
    raidTypes.forEach((type) => {
      const def = CONTRACT_TYPE_DEFINITIONS[type];
      expect(def.group).toBe('raid');
      expect(def.durationMonths).toBe(3);
    });
  });

  it('should define diversionary raid with 1.8 ops tempo', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.DIVERSIONARY_RAID];
    expect(def.opsTempo.min).toBe(1.8);
    expect(def.opsTempo.max).toBe(1.8);
  });

  it('should define objective raid with 1.6 ops tempo', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.OBJECTIVE_RAID];
    expect(def.opsTempo.min).toBe(1.6);
    expect(def.opsTempo.max).toBe(1.6);
  });

  it('should define assassination with 1.9 ops tempo', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.ASSASSINATION];
    expect(def.opsTempo.min).toBe(1.9);
    expect(def.opsTempo.max).toBe(1.9);
  });

  it('should define guerrilla warfare with 2.1 ops tempo and 24 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.GUERRILLA_WARFARE];
    expect(def.group).toBe('guerrilla');
    expect(def.opsTempo.min).toBe(2.1);
    expect(def.opsTempo.max).toBe(2.1);
    expect(def.durationMonths).toBe(24);
  });

  it('should define espionage with 2.4 ops tempo', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.ESPIONAGE];
    expect(def.opsTempo.min).toBe(2.4);
    expect(def.opsTempo.max).toBe(2.4);
    expect(def.durationMonths).toBe(12);
  });

  it('should define sabotage with 2.4 ops tempo and 24 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.SABOTAGE];
    expect(def.opsTempo.min).toBe(2.4);
    expect(def.opsTempo.max).toBe(2.4);
    expect(def.durationMonths).toBe(24);
  });

  it('should define terrorism with 1.9 ops tempo and 3 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.TERRORISM];
    expect(def.group).toBe('guerrilla');
    expect(def.opsTempo.min).toBe(1.9);
    expect(def.opsTempo.max).toBe(1.9);
    expect(def.durationMonths).toBe(3);
  });

  it('should define planetary assault with 1.5 ops tempo and 9 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.PLANETARY_ASSAULT];
    expect(def.group).toBe('special');
    expect(def.opsTempo.min).toBe(1.5);
    expect(def.opsTempo.max).toBe(1.5);
    expect(def.durationMonths).toBe(9);
  });

  it('should define relief duty with 1.4 ops tempo and 9 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.RELIEF_DUTY];
    expect(def.group).toBe('special');
    expect(def.opsTempo.min).toBe(1.4);
    expect(def.opsTempo.max).toBe(1.4);
    expect(def.durationMonths).toBe(9);
  });

  it('should define pirate hunting with 1.0 ops tempo and 6 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.PIRATE_HUNTING];
    expect(def.group).toBe('special');
    expect(def.opsTempo.min).toBe(1.0);
    expect(def.opsTempo.max).toBe(1.0);
    expect(def.durationMonths).toBe(6);
  });

  it('should define mole hunting with 1.2 ops tempo and 6 months', () => {
    const def = CONTRACT_TYPE_DEFINITIONS[AtBContractType.MOLE_HUNTING];
    expect(def.group).toBe('special');
    expect(def.opsTempo.min).toBe(1.2);
    expect(def.opsTempo.max).toBe(1.2);
    expect(def.durationMonths).toBe(6);
  });

  it('should have ops tempo range with min 0.8 and max 2.4', () => {
    let minTempo = Infinity;
    let maxTempo = -Infinity;

    Object.values(CONTRACT_TYPE_DEFINITIONS).forEach((def) => {
      minTempo = Math.min(minTempo, def.opsTempo.min);
      maxTempo = Math.max(maxTempo, def.opsTempo.max);
    });

    expect(minTempo).toBe(0.8);
    expect(maxTempo).toBe(2.4);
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
