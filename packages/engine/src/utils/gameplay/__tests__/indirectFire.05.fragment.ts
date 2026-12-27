import { MovementType } from '@/types/gameplay';

import { resolveIndirectFire, type ISpotterCandidate } from '../indirectFire';
import { makeRequest, makeSpotter } from './indirectFire.test-helpers';

describe('LOS Spotter Modifier Parity (C-5)', () => {
  it('spotter pilot data carries no gunnery term — elite or poor pilots leave the penalty unchanged', () => {
    // Audit C-5: the (gunnery-4)/2 term is artillery-only. A legacy caller
    // still passing the removed spotterGunnery field must not change the
    // penalty (the resolver no longer reads it). The cast simulates a stale
    // pre-fix candidate shape.
    for (const legacyGunnery of [2, 6]) {
      const legacyCandidate = {
        ...makeSpotter({ movementType: MovementType.Stationary }),
        spotterGunnery: legacyGunnery,
      } as ISpotterCandidate;
      const result = resolveIndirectFire(
        makeRequest({ spotterCandidates: [legacyCandidate] }),
      );
      expect(result.permitted).toBe(true);
      expect(result.toHitPenalty).toBe(1);
    }
  });

  it('spotter attacking this turn: base +1 plus attack +1 -> penalty=2', () => {
    // ComputeToHit.java L1540-1544: +1 when spotter.isAttackingThisTurn().
    const result = resolveIndirectFire(
      makeRequest({
        spotterCandidates: [
          makeSpotter({
            movementType: MovementType.Stationary,
            attackedThisTurn: true,
          }),
        ],
      }),
    );
    expect(result.permitted).toBe(true);
    expect(result.toHitPenalty).toBe(2);
    expect(result.spotterAttackedThisTurn).toBe(true);
  });

  it('walked + attacking spotter: base +1, walk +1, attack +1 -> penalty=3', () => {
    const result = resolveIndirectFire(
      makeRequest({
        spotterCandidates: [
          makeSpotter({
            movementType: MovementType.Walk,
            attackedThisTurn: true,
          }),
        ],
      }),
    );
    expect(result.permitted).toBe(true);
    expect(result.spotterWalked).toBe(true);
    expect(result.toHitPenalty).toBe(3);
    expect(result.spotterAttackedThisTurn).toBe(true);
  });

  it('Forward Observer cancels the walk +1 but not the spotter-attacked +1', () => {
    // FO SPA cancels only the represented walked-spotter movement add.
    // Base=1, walk cancelled, attack +1 -> total=2.
    const result = resolveIndirectFire(
      makeRequest({
        spotterCandidates: [
          makeSpotter({
            movementType: MovementType.Walk,
            attackedThisTurn: true,
            pilotSpas: ['forward_observer'],
          }),
        ],
      }),
    );
    expect(result.permitted).toBe(true);
    expect(result.spotterWalked).toBe(true);
    expect(result.forwardObserverApplied).toBe(true);
    expect(result.toHitPenalty).toBe(2);
  });

  it.each([
    ['comm_implant', 0],
    ['boost_comm_implant', 0],
  ] as const)(
    '%s spotter reduces the base indirect LRM spotter penalty by 1',
    (pilotSpa, expectedPenalty) => {
      const result = resolveIndirectFire(
        makeRequest({
          spotterCandidates: [
            makeSpotter({
              movementType: MovementType.Stationary,
              pilotSpas: [pilotSpa],
            }),
          ],
        }),
      );
      expect(result.permitted).toBe(true);
      expect(result.toHitPenalty).toBe(expectedPenalty);
      expect(result.commImplantApplied).toBe(true);
      expect(result.commImplantPenaltyRelief).toBe(1);
    },
  );

  it('comm implant relief stacks with movement and attack penalties without cancelling them', () => {
    const result = resolveIndirectFire(
      makeRequest({
        spotterCandidates: [
          makeSpotter({
            movementType: MovementType.Walk,
            attackedThisTurn: true,
            pilotSpas: ['boost_comm_implant'],
          }),
        ],
      }),
    );
    expect(result.permitted).toBe(true);
    expect(result.spotterWalked).toBe(true);
    expect(result.spotterAttackedThisTurn).toBe(true);
    expect(result.commImplantApplied).toBe(true);
    expect(result.toHitPenalty).toBe(2);
  });
});
