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
  it('should have exactly 19 definitions', () => {
    const definitions = Object.keys(CONTRACT_TYPE_DEFINITIONS);
    expect(definitions).toHaveLength(19);
  });

  it.each([
    [
      AtBContractType.GARRISON_DUTY,
      { name: 'Garrison Duty', group: 'garrison', durationMonths: 18 },
    ],
    [AtBContractType.CADRE_DUTY, { durationMonths: 12 }],
    [AtBContractType.SECURITY_DUTY, { durationMonths: 6 }],
    [AtBContractType.RETAINER, { durationMonths: 12 }],
    [
      AtBContractType.GUERRILLA_WARFARE,
      { group: 'guerrilla', durationMonths: 24 },
    ],
    [AtBContractType.ESPIONAGE, { durationMonths: 12 }],
    [AtBContractType.SABOTAGE, { durationMonths: 24 }],
    [AtBContractType.TERRORISM, { group: 'guerrilla', durationMonths: 3 }],
    [
      AtBContractType.PLANETARY_ASSAULT,
      { group: 'special', durationMonths: 9 },
    ],
    [AtBContractType.RELIEF_DUTY, { group: 'special', durationMonths: 9 }],
    [AtBContractType.PIRATE_HUNTING, { group: 'special', durationMonths: 6 }],
    [AtBContractType.MOLE_HUNTING, { group: 'special', durationMonths: 6 }],
  ])('should define %s', (type, expected) => {
    expect(CONTRACT_TYPE_DEFINITIONS[type]).toMatchObject(expected);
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
