import { Facing, FiringArc, type IHexCoordinate } from '@/types/gameplay';

import {
  calculateFiringArc,
  getTorsoTwistFromSecondaryFacing,
  getTwistedFacing,
  recordedTorsoTwistFacing,
} from '../firingArc';

// =============================================================================
// calculateFiringArc — All 4 arcs × 6 facings
// =============================================================================

describe('calculateFiringArc', () => {
  describe('same hex', () => {
    it('returns Front when attacker and target are in the same hex', () => {
      const pos: IHexCoordinate = { q: 3, r: 3 };
      expect(calculateFiringArc(pos, pos, Facing.North)).toBe(FiringArc.Front);
      expect(calculateFiringArc(pos, pos, Facing.South)).toBe(FiringArc.Front);
    });
  });

  describe('target facing North (0)', () => {
    const targetPos: IHexCoordinate = { q: 0, r: 0 };
    const facing = Facing.North;

    it('detects Front arc — attacker directly ahead (north)', () => {
      expect(calculateFiringArc({ q: 0, r: -2 }, targetPos, facing)).toBe(
        FiringArc.Front,
      );
    });

    it('detects Front arc for northeast adjacent front boundary', () => {
      // NE adjacent hex is exactly on MegaMek's front/right boundary; front wins.
      expect(calculateFiringArc({ q: 1, r: -1 }, targetPos, facing)).toBe(
        FiringArc.Front,
      );
    });

    it('detects Front arc for northwest adjacent front boundary', () => {
      // NW adjacent hex is exactly on MegaMek's front/left boundary; front wins.
      expect(calculateFiringArc({ q: -1, r: 0 }, targetPos, facing)).toBe(
        FiringArc.Front,
      );
    });

    it('detects Rear arc — attacker directly behind (south)', () => {
      expect(calculateFiringArc({ q: 0, r: 2 }, targetPos, facing)).toBe(
        FiringArc.Rear,
      );
    });

    it('detects Right arc — attacker to the right side', () => {
      expect(calculateFiringArc({ q: 2, r: -1 }, targetPos, facing)).toBe(
        FiringArc.Right,
      );
    });

    it('detects Left arc — attacker to the left side', () => {
      expect(calculateFiringArc({ q: -2, r: 1 }, targetPos, facing)).toBe(
        FiringArc.Left,
      );
    });
  });

  describe('target facing South (3)', () => {
    const targetPos: IHexCoordinate = { q: 0, r: 0 };
    const facing = Facing.South;

    it('detects Front arc — attacker south of target', () => {
      expect(calculateFiringArc({ q: 0, r: 2 }, targetPos, facing)).toBe(
        FiringArc.Front,
      );
    });

    it('detects Rear arc — attacker north of target', () => {
      expect(calculateFiringArc({ q: 0, r: -2 }, targetPos, facing)).toBe(
        FiringArc.Rear,
      );
    });
  });

  describe('target facing Southeast (2)', () => {
    const targetPos: IHexCoordinate = { q: 0, r: 0 };
    const facing = Facing.Southeast;

    it('detects Front arc — attacker in southeast direction', () => {
      expect(calculateFiringArc({ q: 1, r: 0 }, targetPos, facing)).toBe(
        FiringArc.Front,
      );
    });

    it('detects Rear arc — attacker in northwest direction', () => {
      expect(calculateFiringArc({ q: -1, r: 0 }, targetPos, facing)).toBe(
        FiringArc.Rear,
      );
    });
  });

  describe('target facing Northeast (1)', () => {
    const targetPos: IHexCoordinate = { q: 0, r: 0 };
    const facing = Facing.Northeast;

    it('detects Front arc — attacker in northeast direction', () => {
      expect(calculateFiringArc({ q: 1, r: -1 }, targetPos, facing)).toBe(
        FiringArc.Front,
      );
    });

    it('detects Rear arc — attacker in southwest direction', () => {
      expect(calculateFiringArc({ q: -1, r: 1 }, targetPos, facing)).toBe(
        FiringArc.Rear,
      );
    });
  });

  describe('target facing Southwest (4)', () => {
    const targetPos: IHexCoordinate = { q: 0, r: 0 };
    const facing = Facing.Southwest;

    it('detects Front arc — attacker in southwest direction', () => {
      expect(calculateFiringArc({ q: -1, r: 1 }, targetPos, facing)).toBe(
        FiringArc.Front,
      );
    });

    it('detects Rear arc — attacker in northeast direction', () => {
      expect(calculateFiringArc({ q: 1, r: -1 }, targetPos, facing)).toBe(
        FiringArc.Rear,
      );
    });
  });

  describe('target facing Northwest (5)', () => {
    const targetPos: IHexCoordinate = { q: 0, r: 0 };
    const facing = Facing.Northwest;

    it('detects Front arc — attacker in northwest direction', () => {
      expect(calculateFiringArc({ q: -1, r: 0 }, targetPos, facing)).toBe(
        FiringArc.Front,
      );
    });

    it('detects Rear arc — attacker in southeast direction', () => {
      expect(calculateFiringArc({ q: 1, r: 0 }, targetPos, facing)).toBe(
        FiringArc.Rear,
      );
    });
  });

  describe('all 6 facings × front/rear symmetry', () => {
    const targetPos: IHexCoordinate = { q: 5, r: 5 };

    // For each facing, a target 2 hexes directly ahead should be Front,
    // and 2 hexes directly behind should be Rear.
    const facingToFrontDelta: Record<number, IHexCoordinate> = {
      [Facing.North]: { q: 0, r: -2 },
      [Facing.Northeast]: { q: 2, r: -2 },
      [Facing.Southeast]: { q: 2, r: 0 },
      [Facing.South]: { q: 0, r: 2 },
      [Facing.Southwest]: { q: -2, r: 2 },
      [Facing.Northwest]: { q: -2, r: 0 },
    };

    for (let f = 0; f < 6; f++) {
      const facing = f as Facing;
      const frontDelta = facingToFrontDelta[f];
      const rearDelta = { q: -frontDelta.q, r: -frontDelta.r };

      it(`facing ${Facing[facing]}: directly ahead is Front`, () => {
        const attackerPos = {
          q: targetPos.q + frontDelta.q,
          r: targetPos.r + frontDelta.r,
        };
        expect(calculateFiringArc(attackerPos, targetPos, facing)).toBe(
          FiringArc.Front,
        );
      });

      it(`facing ${Facing[facing]}: directly behind is Rear`, () => {
        const attackerPos = {
          q: targetPos.q + rearDelta.q,
          r: targetPos.r + rearDelta.r,
        };
        expect(calculateFiringArc(attackerPos, targetPos, facing)).toBe(
          FiringArc.Rear,
        );
      });
    }
  });

  describe('long range', () => {
    it('detects correct arc at distance 5', () => {
      const targetPos: IHexCoordinate = { q: 0, r: 0 };
      expect(calculateFiringArc({ q: 0, r: -5 }, targetPos, Facing.North)).toBe(
        FiringArc.Front,
      );
      expect(calculateFiringArc({ q: 0, r: 5 }, targetPos, Facing.North)).toBe(
        FiringArc.Rear,
      );
    });

    it('detects correct arc at distance 10', () => {
      const targetPos: IHexCoordinate = { q: 0, r: 0 };
      expect(
        calculateFiringArc({ q: 0, r: -10 }, targetPos, Facing.North),
      ).toBe(FiringArc.Front);
    });
  });

  describe('non-origin positions', () => {
    it('works correctly with offset positions', () => {
      const targetPos: IHexCoordinate = { q: 10, r: 10 };
      expect(calculateFiringArc({ q: 10, r: 8 }, targetPos, Facing.North)).toBe(
        FiringArc.Front,
      );
      expect(
        calculateFiringArc({ q: 10, r: 12 }, targetPos, Facing.North),
      ).toBe(FiringArc.Rear);
    });
  });

  describe('spec scenario: target at (5,5) facing North, attacker at (5,3)', () => {
    it('returns Front arc per spec', () => {
      expect(
        calculateFiringArc({ q: 5, r: 3 }, { q: 5, r: 5 }, Facing.North),
      ).toBe(FiringArc.Front);
    });
  });
});

// =============================================================================
// Torso twist
// =============================================================================

// MegaMek 48fcb2f64 MovePath.java:1317-1325: left turns counter-clockwise.
describe('torso twist direction', () => {
  const FACINGS = [0, 1, 2, 3, 4, 5] as readonly Facing[];

  it('left is counter-clockwise and right is clockwise', () => {
    expect(getTwistedFacing(Facing.North, 'left')).toBe(Facing.Northwest);
    expect(getTwistedFacing(Facing.North, 'right')).toBe(Facing.Northeast);
    expect(getTwistedFacing(Facing.South, 'left')).toBe(Facing.Southeast);
    expect(getTwistedFacing(Facing.South, 'right')).toBe(Facing.Southwest);
  });

  it.each(FACINGS)('names the way the torso points from facing %i', (legs) => {
    const torso = (hexsides: number) => ((legs + hexsides) % 6) as Facing;

    expect(getTorsoTwistFromSecondaryFacing(legs, torso(5))).toBe('left');
    expect(getTorsoTwistFromSecondaryFacing(legs, torso(4))).toBe('left');
    expect(getTorsoTwistFromSecondaryFacing(legs, torso(1))).toBe('right');
    expect(getTorsoTwistFromSecondaryFacing(legs, torso(2))).toBe('right');
    expect(getTorsoTwistFromSecondaryFacing(legs, legs)).toBeUndefined();
    expect(getTorsoTwistFromSecondaryFacing(legs, torso(3))).toBeUndefined();
  });

  it('reads the label of a saved battle the way it was written', () => {
    expect(recordedTorsoTwistFacing(Facing.North, 'left')).toBe(
      Facing.Northeast,
    );
    expect(recordedTorsoTwistFacing(Facing.North, 'right')).toBe(
      Facing.Northwest,
    );
  });
});
