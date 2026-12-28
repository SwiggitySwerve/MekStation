/**
 * Tests for NARC/iNarc spotter override (§3)
 *
 * Covers the "NARC / iNarc Spotter Override" requirement from the
 * add-indirect-fire-and-spotter-network spec:
 *   - No-LOS + no spotter + NARC-marked by attacker's team → permitted, basis='narc'
 *   - No-LOS + no spotter + iNarc-marked by attacker's team → permitted, basis='inarc'
 *   - NARC-marked by ENEMY team → rejected (falls through to spotter; none → reject)
 *   - No-LOS + valid LOS spotter + NARC-marked → LOS spotter wins (basis='los')
 *   - LOS on attacker + NARC-marked → direct-fire pass-through (no indirect)
 *   - Both NARC and iNarc true → NARC wins (basis='narc')
 *   - Neither flag set (undefined) → backward-compat: no override, rejected
 */

import {
  resolveIndirectFire,
  type IIndirectFireRequest,
} from '../indirectFire';
import {
  makeBlockedGrid,
  makeRequest,
  makeSpotter,
} from './indirectFire.test-helpers';

// =============================================================================
// Fixtures
// =============================================================================

/** Build a base request with no LOS and no spotters by default. */
function makeNoLosNoSpotterRequest(
  overrides: Partial<IIndirectFireRequest> = {},
): IIndirectFireRequest {
  // The blocked grid's cumulative woods deny attacker LOS from (0,0) to (5,0).
  return makeRequest({
    spotterCandidates: [],
    grid: makeBlockedGrid(),
    ...overrides,
  });
}

// =============================================================================
// §3.1 and §3.2 — NARC or iNarc marked target (attacker's team)
// =============================================================================

describe('NARC and iNarc spotter override', () => {
  it.each([
    ['NARC', { targetNarcMarkedByTeam: true }, 'narc'],
    ['iNarc', { targetINarcMarkedByTeam: true }, 'inarc'],
  ])(
    'permits indirect fire when target is %s-marked by attacker team and no LOS spotter exists',
    (_beacon, mark, basis) => {
      const result = resolveIndirectFire(makeNoLosNoSpotterRequest(mark));

      expect(result.permitted).toBe(true);
      expect(result.isIndirect).toBe(true);
      expect(result.basis).toBe(basis);
      // No human spotter elected — spotterId is absent on the helper result.
      expect(result.spotter).toBeUndefined();
      // Base +1 only — no spotter-walked add since there is no spotter.
      expect(result.toHitPenalty).toBe(1);
      expect(result.spotterWalked).toBe(false);
    },
  );

  it('rejects when NARC mark is by enemy team (flag not set for attacker team)', () => {
    // Simulate an enemy team's NARC mark: the flag for the attacker's team is false.
    const result = resolveIndirectFire(
      makeNoLosNoSpotterRequest({ targetNarcMarkedByTeam: false }),
    );

    expect(result.permitted).toBe(false);
    expect(result.basis).toBeUndefined();
  });
});

// =============================================================================
// §3.3 — NARC precedence over iNarc when both are true
// =============================================================================

describe('NARC vs iNarc precedence', () => {
  it('returns basis="narc" when both NARC and iNarc are true (NARC wins)', () => {
    const result = resolveIndirectFire(
      makeNoLosNoSpotterRequest({
        targetNarcMarkedByTeam: true,
        targetINarcMarkedByTeam: true,
      }),
    );

    expect(result.permitted).toBe(true);
    expect(result.basis).toBe('narc');
    expect(result.toHitPenalty).toBe(1);
  });
});

// =============================================================================
// §3.4 — LOS spotter takes precedence over NARC/iNarc override
// =============================================================================

describe('LOS spotter preference over NARC override', () => {
  it('elects LOS spotter (basis="los") even when target is NARC-marked', () => {
    // Spotter at (5,1) has clear LOS to target at (5,0) despite woods at (3,0).
    const result = resolveIndirectFire(
      makeNoLosNoSpotterRequest({
        targetNarcMarkedByTeam: true,
        // Position (5,1) is off-axis — it has clear LOS to (5,0) but is NOT on
        // the blocked (0,0)→(5,0) line, so it can serve as a valid LOS spotter.
        spotterCandidates: [makeSpotter({ position: { q: 5, r: 1 } })],
      }),
    );

    expect(result.permitted).toBe(true);
    expect(result.basis).toBe('los');
    // LOS spotter is stationary → base penalty only.
    expect(result.toHitPenalty).toBe(1);
    expect(result.spotter).toBeDefined();
    expect(result.spotter?.entityId).toBe('spotter-1');
  });
});

// =============================================================================
// §3.5 — Attacker has LOS → direct-fire pass-through, NARC irrelevant
// =============================================================================

describe('direct-fire pass-through ignores NARC', () => {
  it('returns isIndirect=false when attacker has LOS, regardless of NARC mark', () => {
    const result = resolveIndirectFire(
      makeRequest({
        attackerHasLOS: true,
        spotterCandidates: [],
        targetNarcMarkedByTeam: true,
        targetINarcMarkedByTeam: true,
      }),
    );

    expect(result.permitted).toBe(true);
    expect(result.isIndirect).toBe(false);
    expect(result.toHitPenalty).toBe(0);
    // basis is absent for direct-fire results.
    expect(result.basis).toBeUndefined();
  });
});
