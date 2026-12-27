import {
  FactionStandingLevel,
  STANDING_LEVEL_THRESHOLDS,
  REGARD_DELTAS,
  getStandingLevel,
} from '../IFactionStanding';

describe('FactionStandingLevel', () => {
  it('should have 9 levels from LEVEL_0 to LEVEL_8', () => {
    expect(FactionStandingLevel.LEVEL_0).toBe(0);
    expect(FactionStandingLevel.LEVEL_1).toBe(1);
    expect(FactionStandingLevel.LEVEL_2).toBe(2);
    expect(FactionStandingLevel.LEVEL_3).toBe(3);
    expect(FactionStandingLevel.LEVEL_4).toBe(4);
    expect(FactionStandingLevel.LEVEL_5).toBe(5);
    expect(FactionStandingLevel.LEVEL_6).toBe(6);
    expect(FactionStandingLevel.LEVEL_7).toBe(7);
    expect(FactionStandingLevel.LEVEL_8).toBe(8);
  });
});

describe('STANDING_LEVEL_THRESHOLDS', () => {
  // Regard moves in fractions, so the whole numbers below do not see every edge.
  it('should give each level its range without a gap', () => {
    expect(STANDING_LEVEL_THRESHOLDS).toEqual({
      [FactionStandingLevel.LEVEL_0]: { min: -60, max: -50 },
      [FactionStandingLevel.LEVEL_1]: { min: -50, max: -40 },
      [FactionStandingLevel.LEVEL_2]: { min: -40, max: -25 },
      [FactionStandingLevel.LEVEL_3]: { min: -25, max: -10 },
      [FactionStandingLevel.LEVEL_4]: { min: -10, max: 10 },
      [FactionStandingLevel.LEVEL_5]: { min: 10, max: 25 },
      [FactionStandingLevel.LEVEL_6]: { min: 25, max: 40 },
      [FactionStandingLevel.LEVEL_7]: { min: 40, max: 50 },
      [FactionStandingLevel.LEVEL_8]: { min: 50, max: 60 },
    });
  });
});

describe('REGARD_DELTAS', () => {
  it('should define all required regard deltas', () => {
    expect(REGARD_DELTAS.CONTRACT_SUCCESS).toBe(1.875);
    expect(REGARD_DELTAS.CONTRACT_PARTIAL).toBe(0.625);
    expect(REGARD_DELTAS.CONTRACT_FAILURE).toBe(-1.875);
    expect(REGARD_DELTAS.CONTRACT_BREACH).toBe(-5.15625);
    expect(REGARD_DELTAS.ACCEPT_ENEMY_CONTRACT).toBe(-1.875);
    expect(REGARD_DELTAS.REFUSE_BATCHALL).toBe(-10.3125);
    expect(REGARD_DELTAS.YEARLY_DECAY).toBe(0.375);
  });
});

describe('getStandingLevel()', () => {
  it.each([
    [-60, FactionStandingLevel.LEVEL_0],
    [-55, FactionStandingLevel.LEVEL_0],
    [-50, FactionStandingLevel.LEVEL_0],
    [-49, FactionStandingLevel.LEVEL_1],
    [-45, FactionStandingLevel.LEVEL_1],
    [-40, FactionStandingLevel.LEVEL_1],
    [-39, FactionStandingLevel.LEVEL_2],
    [-32, FactionStandingLevel.LEVEL_2],
    [-25, FactionStandingLevel.LEVEL_2],
    [-24, FactionStandingLevel.LEVEL_3],
    [-17, FactionStandingLevel.LEVEL_3],
    [-10, FactionStandingLevel.LEVEL_3],
    [-9, FactionStandingLevel.LEVEL_4],
    [0, FactionStandingLevel.LEVEL_4],
    [10, FactionStandingLevel.LEVEL_4],
    [11, FactionStandingLevel.LEVEL_5],
    [17, FactionStandingLevel.LEVEL_5],
    [25, FactionStandingLevel.LEVEL_5],
    [26, FactionStandingLevel.LEVEL_6],
    [32, FactionStandingLevel.LEVEL_6],
    [40, FactionStandingLevel.LEVEL_6],
    [41, FactionStandingLevel.LEVEL_7],
    [45, FactionStandingLevel.LEVEL_7],
    [50, FactionStandingLevel.LEVEL_7],
    [51, FactionStandingLevel.LEVEL_8],
    [55, FactionStandingLevel.LEVEL_8],
    [60, FactionStandingLevel.LEVEL_8],
  ])('should map regard %d to level %d', (regard, level) => {
    expect(getStandingLevel(regard)).toBe(level);
  });

  describe('Clamping', () => {
    it('should clamp regard below -60 to LEVEL_0', () => {
      expect(getStandingLevel(-100)).toBe(FactionStandingLevel.LEVEL_0);
      expect(getStandingLevel(-1000)).toBe(FactionStandingLevel.LEVEL_0);
    });

    it('should clamp regard above +60 to LEVEL_8', () => {
      expect(getStandingLevel(100)).toBe(FactionStandingLevel.LEVEL_8);
      expect(getStandingLevel(1000)).toBe(FactionStandingLevel.LEVEL_8);
    });
  });
});
