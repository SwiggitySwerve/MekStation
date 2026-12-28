import {
  Facing,
  makeDisplacementGrid,
  makeBlockedDfaDisplacementGrid,
  makeDominoDisplacementGrid,
  makeFriendlyPreferredDisplacementGrid,
  computeDisplacementWithDominoChain,
  computeDfaDisplacementOutcome,
  computePreferredDisplacement,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('physical displacement helpers', () => {
    /** A side-entered occupied displacement with a step-out for `blockerUnitId`. */
    const stepOutDomino = (blockerUnitId: string) =>
      computeDisplacementWithDominoChain({
        grid: makeDominoDisplacementGrid(),
        unitId: 'target',
        from: { q: 1, r: 0 },
        to: { q: 1, r: 1 },
        reason: 'charge',
        blockerStepOutDecision: {
          blockerUnitId,
          from: { q: 1, r: 1 },
          response: 'move',
          psrPassed: true,
          context: {
            sideEntered: true,
            blockerJumped: false,
            legalStepOptions: [
              { kind: 'forward', to: { q: 2, r: 0 } },
              { kind: 'backward', to: { q: 0, r: 2 } },
            ],
          },
          path: [{ q: 2, r: 0 }],
        },
      });

    it('accepts a blocker voluntary step-out path for side-entered occupied displacement', () => {
      expect(stepOutDomino('domino-blocker')).toEqual([
        {
          unitId: 'domino-blocker',
          from: { q: 1, r: 1 },
          to: { q: 2, r: 0 },
          reason: 'domino_step_out',
        },
        {
          unitId: 'target',
          from: { q: 1, r: 0 },
          to: { q: 1, r: 1 },
          reason: 'charge',
        },
      ]);
    });

    it('falls back to forced domino when blocker step-out decision is invalid', () => {
      expect(stepOutDomino('other-blocker')).toEqual([
        {
          unitId: 'target',
          from: { q: 1, r: 0 },
          to: { q: 1, r: 1 },
          reason: 'charge',
        },
        {
          unitId: 'domino-blocker',
          from: { q: 1, r: 1 },
          to: { q: 1, r: 2 },
          reason: 'domino',
        },
      ]);
    });

    it.each([
      [true, 'dfa'],
      [false, 'dfa_miss'],
    ])(
      'models source-backed DFA displacement order when hit is %s',
      (hit, reason) => {
        expect(
          computeDfaDisplacementOutcome({
            grid: makeDisplacementGrid(),
            attackerId: 'attacker',
            attackerPosition: { q: 0, r: 0 },
            attackerFacing: Facing.South,
            targetId: 'target',
            targetPosition: { q: 1, r: 0 },
            hit,
          }).displacements,
        ).toEqual([
          {
            unitId: 'target',
            from: { q: 1, r: 0 },
            to: { q: 1, r: 1 },
            reason,
          },
          {
            unitId: 'attacker',
            from: { q: 0, r: 0 },
            to: { q: 1, r: 0 },
            reason,
          },
        ]);
      },
    );

    it('prefers non-friendly DFA miss displacement before falling back to occupied friendly hexes', () => {
      const grid = makeFriendlyPreferredDisplacementGrid();

      expect(
        computePreferredDisplacement(
          grid,
          'target',
          { q: 1, r: 0 },
          Facing.South,
        ),
      ).toEqual({ q: 1, r: 1 });
      expect(
        computePreferredDisplacement(
          grid,
          'target',
          { q: 1, r: 0 },
          Facing.South,
          { friendlyUnitIds: ['target-friend'] },
        ),
      ).toEqual({ q: 0, r: 1 });
      expect(
        computeDfaDisplacementOutcome({
          grid,
          attackerId: 'attacker',
          attackerPosition: { q: 0, r: 0 },
          attackerFacing: Facing.South,
          targetId: 'target',
          targetPosition: { q: 1, r: 0 },
          hit: false,
          targetFriendlyUnitIds: ['target-friend'],
        }).displacements,
      ).toEqual([
        {
          unitId: 'target',
          from: { q: 1, r: 0 },
          to: { q: 0, r: 1 },
          reason: 'dfa_miss',
        },
        {
          unitId: 'attacker',
          from: { q: 0, r: 0 },
          to: { q: 1, r: 0 },
          reason: 'dfa_miss',
        },
      ]);
    });

    it('identifies source-backed DFA impossible-displacement destruction', () => {
      const grid = makeBlockedDfaDisplacementGrid();
      const base = {
        grid,
        attackerId: 'attacker',
        attackerPosition: { q: 0, r: 0 },
        attackerFacing: Facing.South,
        targetId: 'target',
        targetPosition: { q: 1, r: 0 },
      };

      expect(computeDfaDisplacementOutcome({ ...base, hit: true })).toEqual({
        displacements: [
          {
            unitId: 'attacker',
            from: { q: 0, r: 0 },
            to: { q: 1, r: 0 },
            reason: 'dfa',
          },
        ],
        impossibleDisplacementDestroyedUnitId: 'target',
      });

      expect(computeDfaDisplacementOutcome({ ...base, hit: false })).toEqual({
        displacements: [],
        impossibleDisplacementDestroyedUnitId: 'attacker',
      });
    });
  });
});
