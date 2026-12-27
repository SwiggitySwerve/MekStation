/**
 * Tests for the AI Difficulty Tier Registry.
 *
 * Covers the `AI Difficulty Tier Registry` requirement of
 * `add-ai-terrain-aware-movement` — scenarios "Every tier resolves to a
 * parameter record", "Unknown tier name throws", "Default tier is Regular",
 * and the registry shape from design D3.
 */

import type { AITierName } from '../ai/AITierRegistry';

import { getTierParameters, resolveTierParameters } from '../ai/AITierRegistry';

const ALL_TIERS: AITierName[] = ['Green', 'Regular', 'Veteran', 'Elite'];

describe('AITierRegistry', () => {
  describe('getTierParameters — unknown tier throws', () => {
    it('throws an error naming the invalid tier and the valid tiers', () => {
      expect(() => getTierParameters('Legendary' as AITierName)).toThrow(
        'Unknown AI tier: "Legendary". Valid tiers: Green, Regular, Veteran, Elite',
      );
    });
  });

  describe('resolveTierParameters — default tier', () => {
    it('falls back to Regular when no tier name is supplied', () => {
      expect(resolveTierParameters(undefined).tier).toBe('Regular');
    });

    it('returns the named tier when one is supplied', () => {
      expect(resolveTierParameters('Veteran').tier).toBe('Veteran');
      expect(resolveTierParameters('Elite').tier).toBe('Elite');
    });
  });

  describe('legacy tiers disable the pathfinder (design D4)', () => {
    it('Green has pathfinderEnabled false and zeroed weights', () => {
      const m = getTierParameters('Green').movement;
      expect(m.pathfinderEnabled).toBe(false);
      expect(m.coverWeight).toBe(0);
      expect(m.losDenialWeight).toBe(0);
      expect(m.terrainCostWeight).toBe(0);
    });

    it('Regular has pathfinderEnabled false and zeroed weights', () => {
      const m = getTierParameters('Regular').movement;
      expect(m.pathfinderEnabled).toBe(false);
      expect(m.coverWeight).toBe(0);
      expect(m.losDenialWeight).toBe(0);
      expect(m.terrainCostWeight).toBe(0);
    });
  });

  describe('pathfinder tiers enable the pathfinder (design D4)', () => {
    it('Veteran has pathfinderEnabled true with non-zero weights', () => {
      const m = getTierParameters('Veteran').movement;
      expect(m.pathfinderEnabled).toBe(true);
      expect(m.coverWeight).toBeGreaterThan(0);
      expect(m.losDenialWeight).toBeGreaterThan(0);
      expect(m.terrainCostWeight).toBeGreaterThan(0);
    });

    it('Elite has pathfinderEnabled true with non-zero weights', () => {
      const m = getTierParameters('Elite').movement;
      expect(m.pathfinderEnabled).toBe(true);
      expect(m.coverWeight).toBeGreaterThan(0);
      expect(m.losDenialWeight).toBeGreaterThan(0);
      expect(m.terrainCostWeight).toBeGreaterThan(0);
    });

    it('Elite weights every new term at least as heavily as Veteran', () => {
      const v = getTierParameters('Veteran').movement;
      const e = getTierParameters('Elite').movement;
      expect(e.coverWeight).toBeGreaterThanOrEqual(v.coverWeight);
      expect(e.losDenialWeight).toBeGreaterThanOrEqual(v.losDenialWeight);
      expect(e.terrainCostWeight).toBeGreaterThanOrEqual(v.terrainCostWeight);
    });
  });

  // ===========================================================================
  // `add-ai-resource-planning` (A2) — Requirement: Resource-Planning Tier
  // Parameters. Scenarios "Every tier resolves a resource block" and
  // "Lower tiers disable resource planning".
  // ===========================================================================
  describe('resource block — lower tiers disable resource planning', () => {
    it.each([
      ['Green', false],
      ['Regular', true],
    ] as const)(
      'tier %s has zeroed weights and no lookahead; picks fire modes: %s',
      (tier, picksModes) => {
        const r = getTierParameters(tier).resource;
        expect(r.heatLookaheadTurns).toBe(0);
        expect(r.ammoConservationWeight).toBe(0);
        expect(r.critSeekingWeight).toBe(0);
        expect(r.weaponModeSelection).toBe(picksModes);
      },
    );
  });

  describe('resource block — Veteran/Elite are populated and active', () => {
    it.each(['Veteran', 'Elite'] as const)(
      'tier %s has an active resource block',
      (tier) => {
        const r = getTierParameters(tier).resource;
        expect(r.heatLookaheadTurns).toBeGreaterThan(0);
        expect(r.ammoConservationWeight).toBeGreaterThan(0);
        expect(r.critSeekingWeight).toBeGreaterThan(0);
        expect(r.weaponModeSelection).toBe(true);
      },
    );

    it('Elite weights every resource term at least as heavily as Veteran', () => {
      const v = getTierParameters('Veteran').resource;
      const e = getTierParameters('Elite').resource;
      expect(e.heatLookaheadTurns).toBeGreaterThanOrEqual(v.heatLookaheadTurns);
      expect(e.ammoConservationWeight).toBeGreaterThanOrEqual(
        v.ammoConservationWeight,
      );
      expect(e.critSeekingWeight).toBeGreaterThanOrEqual(v.critSeekingWeight);
    });
  });

  // ===========================================================================
  // `add-ai-coordination-tactics` (A3a) — Requirement: Coordination Tier
  // Parameters. Scenarios "Every tier resolves a coordination block" and
  // "Veteran tier excludes coordination".
  // ===========================================================================
  describe('coordination block — Green/Regular/Veteran are fully inert', () => {
    it.each(['Green', 'Regular', 'Veteran'] as const)(
      'tier %s disables coordination with zeroed weights',
      (tier) => {
        const c = getTierParameters(tier).coordination;
        expect(c.lanceCoordination).toBe(false);
        expect(c.cohesionRadius).toBe(0);
        expect(c.cohesionWeight).toBe(0);
        expect(c.focusFireWeight).toBe(0);
      },
    );

    it('Veteran stays exactly A1+A2 depth — coordination disabled', () => {
      // Per design D5: `Veteran` must remain exactly the depth of the
      // movement + resource blocks, with no coordination behavior.
      const veteran = getTierParameters('Veteran');
      expect(veteran.coordination.lanceCoordination).toBe(false);
      // A1 + A2 blocks are still active on Veteran (proves "A1+A2 depth").
      expect(veteran.movement.pathfinderEnabled).toBe(true);
      expect(veteran.resource.heatLookaheadTurns).toBe(3);
    });
  });

  describe('coordination block — Elite is populated and active', () => {
    it('Elite enables lance coordination with active weights', () => {
      const c = getTierParameters('Elite').coordination;
      expect(c.lanceCoordination).toBe(true);
      expect(c.cohesionRadius).toBeGreaterThan(0);
      expect(c.cohesionWeight).toBeGreaterThan(0);
      expect(c.focusFireWeight).toBeGreaterThan(0);
    });
  });

  describe('A3a registration is additive — movement/resource untouched', () => {
    it.each(ALL_TIERS)(
      'tier %s movement and resource blocks match their A1/A2 values',
      (tier) => {
        // A3a only ADDs the `coordination` block — the movement and resource
        // blocks must be byte-identical to A1 / A2.
        const params = getTierParameters(tier);
        const pathfinderTier = tier === 'Veteran' || tier === 'Elite';
        expect(params.movement.pathfinderEnabled).toBe(pathfinderTier);
        const resourceActive = tier === 'Veteran' || tier === 'Elite';
        expect(params.resource.heatLookaheadTurns > 0).toBe(resourceActive);
      },
    );
  });

  // ===========================================================================
  // `add-ai-advanced-systems` (A4) — Requirement: Advanced-Systems Tier
  // Parameters. Scenarios "Every tier resolves an advanced block" and
  // "Lower tiers ignore advanced systems".
  // ===========================================================================
  describe('advanced block — Green/Regular/Veteran are fully inert', () => {
    it.each(['Green', 'Regular', 'Veteran'] as const)(
      'tier %s disables advanced systems with zeroed weights',
      (tier) => {
        const a = getTierParameters(tier).advanced;
        expect(a.advancedSystems).toBe(false);
        expect(a.jumpTacticsWeight).toBe(0);
        expect(a.ecmAvoidanceWeight).toBe(0);
        expect(a.ecmCoverageWeight).toBe(0);
        expect(a.visionWeight).toBe(0);
      },
    );
  });

  describe('advanced block — Elite is populated and active', () => {
    it('Elite enables advanced systems with non-zero weights', () => {
      const a = getTierParameters('Elite').advanced;
      expect(a.advancedSystems).toBe(true);
      expect(a.jumpTacticsWeight).toBeGreaterThan(0);
      expect(a.ecmAvoidanceWeight).toBeGreaterThan(0);
      expect(a.ecmCoverageWeight).toBeGreaterThan(0);
      expect(a.visionWeight).toBeGreaterThan(0);
    });
  });

  describe('A4 registration is additive — earlier blocks untouched', () => {
    it.each(ALL_TIERS)(
      'tier %s movement/resource/coordination blocks are unchanged',
      (tier) => {
        // A4 only ADDs the `advanced` block — the movement, resource, and
        // coordination blocks must be byte-identical to A1 / A2 / A3a.
        const params = getTierParameters(tier);
        const pathfinderTier = tier === 'Veteran' || tier === 'Elite';
        expect(params.movement.pathfinderEnabled).toBe(pathfinderTier);
        const resourceActive = tier === 'Veteran' || tier === 'Elite';
        expect(params.resource.heatLookaheadTurns > 0).toBe(resourceActive);
        const coordinationActive = tier === 'Elite';
        expect(params.coordination.lanceCoordination).toBe(coordinationActive);
      },
    );
  });
});
