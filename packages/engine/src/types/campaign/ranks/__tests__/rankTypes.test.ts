import {
  Profession,
  type IRank,
  createEmptyRank,
  createRanks,
} from '../rankTypes';

describe('rankTypes', () => {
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
