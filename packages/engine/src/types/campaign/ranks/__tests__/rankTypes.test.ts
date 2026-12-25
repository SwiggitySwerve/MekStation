import {
  Profession,
  type IRank,
  RANK_TIERS,
  createEmptyRank,
  createRanks,
} from '../rankTypes';

describe('rankTypes', () => {
  describe('RANK_TIERS', () => {
    it('should have TOTAL equal to 51', () => {
      expect(RANK_TIERS.TOTAL).toBe(51);
    });

    it('should have correct enlisted tier boundaries', () => {
      expect(RANK_TIERS.ENLISTED_MIN).toBe(0);
      expect(RANK_TIERS.ENLISTED_MAX).toBe(20);
    });

    it('should have correct warrant officer tier boundaries', () => {
      expect(RANK_TIERS.WARRANT_MIN).toBe(21);
      expect(RANK_TIERS.WARRANT_MAX).toBe(30);
    });

    it('should have correct officer tier boundaries', () => {
      expect(RANK_TIERS.OFFICER_MIN).toBe(31);
      expect(RANK_TIERS.OFFICER_MAX).toBe(50);
    });
  });

  describe('Profession enum', () => {
    it('should have 9 profession values', () => {
      const professions = Object.values(Profession);
      expect(professions).toHaveLength(9);
    });

    it('should have all unique profession values', () => {
      const professions = Object.values(Profession);
      const uniqueProfessions = new Set(professions);
      expect(uniqueProfessions.size).toBe(professions.length);
    });
  });

  describe('createEmptyRank', () => {
    it('should return a rank with empty names object', () => {
      const rank = createEmptyRank();
      expect(rank.names).toEqual({});
    });

    it('should return a rank with officer set to false', () => {
      const rank = createEmptyRank();
      expect(rank.officer).toBe(false);
    });

    it('should return a rank with payMultiplier of 1.0', () => {
      const rank = createEmptyRank();
      expect(rank.payMultiplier).toBe(1.0);
    });
  });

  describe('createRanks', () => {
    it('should return an array of length 51', () => {
      const ranks = createRanks({});
      expect(ranks).toHaveLength(51);
    });

    it('should populate specified indices with provided ranks', () => {
      const customRank: IRank = {
        names: { [Profession.MEKWARRIOR]: 'Colonel' },
        officer: true,
        payMultiplier: 2.5,
      };
      const ranks = createRanks({ 50: customRank });
      expect(ranks[50]).toBe(customRank);
    });

    it('should fill unpopulated indices with empty ranks', () => {
      const customRank: IRank = {
        names: { [Profession.MEKWARRIOR]: 'Major' },
        officer: true,
        payMultiplier: 2.0,
      };
      const ranks = createRanks({ 0: customRank });
      expect(ranks[1]).toEqual(createEmptyRank());
    });

    it('should return a frozen array', () => {
      const ranks = createRanks({});
      expect(Object.isFrozen(ranks)).toBe(true);
    });
  });
});
