/**
 * Tests for the AI Difficulty Tier Registry.
 *
 * Covers the `AI Difficulty Tier Registry` requirement of
 * `add-ai-terrain-aware-movement` — scenarios "Every tier resolves to a
 * parameter record", "Unknown tier name throws", "Default tier is Regular",
 * and the registry shape from design D3.
 */

import type { AITierName } from '../ai/AITierRegistry';

import {
  INERT_ADVANCED_PARAMETERS,
  INERT_COORDINATION_PARAMETERS,
  INERT_RESOURCE_PARAMETERS,
  getTierParameters,
  resolveAdvancedParameters,
  resolveCoordinationParameters,
  resolveResourceParameters,
  resolveTierParameters,
} from '../ai/AITierRegistry';

describe('AITierRegistry', () => {
  describe('getTierParameters — unknown tier throws', () => {
    it('throws an error naming the invalid tier and the valid tiers', () => {
      expect(() => getTierParameters('Legendary' as AITierName)).toThrow(
        /Legendary/,
      );
      expect(() => getTierParameters('Legendary' as AITierName)).toThrow(
        /Green/,
      );
      expect(() => getTierParameters('Legendary' as AITierName)).toThrow(
        /Regular/,
      );
      expect(() => getTierParameters('Legendary' as AITierName)).toThrow(
        /Veteran/,
      );
      expect(() => getTierParameters('Legendary' as AITierName)).toThrow(
        /Elite/,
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

  describe('resource block — lower tiers disable resource planning', () => {
    it.each([
      ['Green', false],
      ['Regular', true],
    ] as const)(
      'tier %s has zeroed weights and no lookahead; picks fire modes: %s',
      (tier, picksModes) => {
        const r = resolveResourceParameters(getTierParameters(tier));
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
        const r = resolveResourceParameters(getTierParameters(tier));
        expect(r.heatLookaheadTurns).toBeGreaterThan(0);
        expect(r.ammoConservationWeight).toBeGreaterThan(0);
        expect(r.critSeekingWeight).toBeGreaterThan(0);
        expect(r.weaponModeSelection).toBe(true);
      },
    );

    it('Elite weights every resource term at least as heavily as Veteran', () => {
      const v = resolveResourceParameters(getTierParameters('Veteran'));
      const e = resolveResourceParameters(getTierParameters('Elite'));
      expect(e.heatLookaheadTurns).toBeGreaterThanOrEqual(v.heatLookaheadTurns);
      expect(e.ammoConservationWeight).toBeGreaterThanOrEqual(
        v.ammoConservationWeight,
      );
      expect(e.critSeekingWeight).toBeGreaterThanOrEqual(v.critSeekingWeight);
    });
  });

  describe('resolveResourceParameters — fallback for pre-A2 records', () => {
    it('returns the inert block when a record has no resource field', () => {
      const legacyRecord = { tier: 'Veteran', movement: {} } as never;
      const r = resolveResourceParameters(legacyRecord);
      expect(r).toBe(INERT_RESOURCE_PARAMETERS);
      expect(r.heatLookaheadTurns).toBe(0);
      expect(r.weaponModeSelection).toBe(false);
    });
  });

  describe('coordination block — Green/Regular/Veteran are fully inert', () => {
    it.each(['Green', 'Regular', 'Veteran'] as const)(
      'tier %s disables coordination with zeroed weights',
      (tier) => {
        const c = resolveCoordinationParameters(getTierParameters(tier));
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
      expect(resolveCoordinationParameters(veteran).lanceCoordination).toBe(
        false,
      );
      // A1 + A2 blocks are still active on Veteran (proves "A1+A2 depth").
      expect(veteran.movement.pathfinderEnabled).toBe(true);
      expect(resolveResourceParameters(veteran).heatLookaheadTurns).toBe(3);
    });
  });

  describe('coordination block — Elite is populated and active', () => {
    it('Elite enables lance coordination with active weights', () => {
      const c = resolveCoordinationParameters(getTierParameters('Elite'));
      expect(c.lanceCoordination).toBe(true);
      expect(c.cohesionRadius).toBeGreaterThan(0);
      expect(c.cohesionWeight).toBeGreaterThan(0);
      expect(c.focusFireWeight).toBeGreaterThan(0);
    });
  });

  describe('resolveCoordinationParameters — fallback for pre-A3a records', () => {
    it('returns the inert block when a record has no coordination field', () => {
      const legacyRecord = { tier: 'Elite', movement: {} } as never;
      const c = resolveCoordinationParameters(legacyRecord);
      expect(c).toBe(INERT_COORDINATION_PARAMETERS);
      expect(c.lanceCoordination).toBe(false);
    });
  });

  describe('advanced block — Green/Regular/Veteran are fully inert', () => {
    it.each(['Green', 'Regular', 'Veteran'] as const)(
      'tier %s disables advanced systems with zeroed weights',
      (tier) => {
        const a = resolveAdvancedParameters(getTierParameters(tier));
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
      const a = resolveAdvancedParameters(getTierParameters('Elite'));
      expect(a.advancedSystems).toBe(true);
      expect(a.jumpTacticsWeight).toBeGreaterThan(0);
      expect(a.ecmAvoidanceWeight).toBeGreaterThan(0);
      expect(a.ecmCoverageWeight).toBeGreaterThan(0);
      expect(a.visionWeight).toBeGreaterThan(0);
    });
  });

  describe('resolveAdvancedParameters — fallback for pre-A4 records', () => {
    it('returns the inert block when a record has no advanced field', () => {
      const legacyRecord = { tier: 'Elite', movement: {} } as never;
      const a = resolveAdvancedParameters(legacyRecord);
      expect(a).toBe(INERT_ADVANCED_PARAMETERS);
      expect(a.advancedSystems).toBe(false);
    });
  });
});
