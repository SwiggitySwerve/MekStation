import { MovementType } from '@/types/gameplay';

import {
  isEligibleSpotter,
  calculateSpotterMovementPenalty,
  spotterHasLOS,
  findBestSpotter,
} from '../indirectFire';
import {
  makeBlockedGrid,
  makeClearGrid,
  makeSpotter,
} from './indirectFire.test-helpers';

// =============================================================================
// 15.1: LRM Indirect Fire Mode
// =============================================================================

describe('Spotter Mechanics', () => {
  describe('isEligibleSpotter', () => {
    it('should accept stationary operational friendly unit', () => {
      const spotter = makeSpotter();
      expect(isEligibleSpotter(spotter, 'attacker-1', 'team-A')).toBe(true);
    });

    it.each([MovementType.Walk, MovementType.Run, MovementType.Jump])(
      'should accept %s friendly unit',
      (movementType) => {
        const spotter = makeSpotter({ movementType });
        expect(isEligibleSpotter(spotter, 'attacker-1', 'team-A')).toBe(true);
      },
    );

    it('should reject sprinting or evading spotters', () => {
      expect(
        isEligibleSpotter(
          makeSpotter({ sprintedThisTurn: true }),
          'attacker-1',
          'team-A',
        ),
      ).toBe(false);
      expect(
        isEligibleSpotter(
          makeSpotter({ isEvading: true }),
          'attacker-1',
          'team-A',
        ),
      ).toBe(false);
    });

    it('should reject destroyed/shutdown spotter', () => {
      const spotter = makeSpotter({ isOperational: false });
      expect(isEligibleSpotter(spotter, 'attacker-1', 'team-A')).toBe(false);
    });

    it('should reject spotter from different team', () => {
      const spotter = makeSpotter({ teamId: 'team-B' });
      expect(isEligibleSpotter(spotter, 'attacker-1', 'team-A')).toBe(false);
    });

    it('should reject attacker as its own spotter', () => {
      const spotter = makeSpotter({ entityId: 'attacker-1' });
      expect(isEligibleSpotter(spotter, 'attacker-1', 'team-A')).toBe(false);
    });

    it('should reject airborne aerospace spotter without recon or imager equipment', () => {
      const spotter = makeSpotter({ isAirborneAerospace: true });
      expect(isEligibleSpotter(spotter, 'attacker-1', 'team-A')).toBe(false);
    });

    it('should accept airborne aerospace spotter with represented recon equipment', () => {
      const spotter = makeSpotter({
        isAirborneAerospace: true,
        airborneAeroSpottingEquipment: { reconCamera: true },
      });
      expect(isEligibleSpotter(spotter, 'attacker-1', 'team-A')).toBe(true);
    });
  });

  describe('calculateSpotterMovementPenalty', () => {
    it.each([
      [MovementType.Stationary, 0],
      [MovementType.Walk, 1],
      [MovementType.Run, 2],
      [MovementType.Jump, 3],
    ] as const)(
      'maps %s to MegaMek spotter penalty %i',
      (movement, penalty) => {
        expect(
          calculateSpotterMovementPenalty(
            makeSpotter({ movementType: movement }),
          ),
        ).toBe(penalty);
      },
    );

    it('does not apply a movement penalty to infantry spotters', () => {
      expect(
        calculateSpotterMovementPenalty(
          makeSpotter({ movementType: MovementType.Jump, isInfantry: true }),
        ),
      ).toBe(0);
    });
  });

  describe('spotterHasLOS', () => {
    it('should return hasLOS true on clear grid', () => {
      const spotter = makeSpotter({ position: { q: 2, r: 0 } });
      const result = spotterHasLOS(spotter, { q: 5, r: 0 }, makeClearGrid());
      expect(result.hasLOS).toBe(true);
    });

    it('should return hasLOS false when blocked by terrain', () => {
      const spotter = makeSpotter({ position: { q: 0, r: 0 } });
      const result = spotterHasLOS(spotter, { q: 5, r: 0 }, makeBlockedGrid());
      expect(result.hasLOS).toBe(false);
    });
  });

  describe('findBestSpotter', () => {
    it('should prefer stationary spotter over walking spotter', () => {
      const walking = makeSpotter({
        entityId: 'walker',
        movementType: MovementType.Walk,
        position: { q: 3, r: 1 },
      });
      const stationary = makeSpotter({
        entityId: 'stander',
        movementType: MovementType.Stationary,
        position: { q: 3, r: -1 },
      });
      const result = findBestSpotter(
        [walking, stationary],
        'attacker-1',
        'team-A',
        { q: 5, r: 0 },
        makeClearGrid(),
      );
      expect(result).not.toBeNull();
      expect(result!.spotter.entityId).toBe('stander');
    });

    it('counts the +1 for a spotter that attacked when picking one', () => {
      const fired = makeSpotter({
        entityId: 'fired',
        position: { q: 4, r: 0 },
        attackedThisTurn: true,
      });
      const idle = makeSpotter({
        entityId: 'idle',
        position: { q: 2, r: 0 },
      });
      const pick = (tagged?: boolean) =>
        findBestSpotter(
          [fired, idle],
          'attacker-1',
          'team-A',
          { q: 5, r: 0 },
          makeClearGrid(),
          undefined,
          tagged,
        )?.spotter.entityId;
      expect(pick()).toBe('idle');
      // A tagged target costs the attacker nothing, so the nearer one wins.
      expect(pick(true)).toBe('fired');
    });

    it('should fall back to walking spotter when no stationary available', () => {
      const walking = makeSpotter({
        entityId: 'walker',
        movementType: MovementType.Walk,
        position: { q: 3, r: 1 },
      });
      const result = findBestSpotter(
        [walking],
        'attacker-1',
        'team-A',
        { q: 5, r: 0 },
        makeClearGrid(),
      );
      expect(result).not.toBeNull();
      expect(result!.spotter.entityId).toBe('walker');
    });

    it('should return null when no eligible spotters', () => {
      const result = findBestSpotter(
        [],
        'attacker-1',
        'team-A',
        { q: 5, r: 0 },
        makeClearGrid(),
      );
      expect(result).toBeNull();
    });

    it('should skip spotters without LOS to target', () => {
      const grid = makeBlockedGrid();
      // Spotter at (0,0) can't see (5,0) through heavy woods at (3,0)
      const noLOS = makeSpotter({
        entityId: 'no-los',
        position: { q: 0, r: 0 },
      });
      // Spotter at (5,-1) has clear LOS to (5,0)
      const hasLOS = makeSpotter({
        entityId: 'has-los',
        position: { q: 5, r: -1 },
      });
      const result = findBestSpotter(
        [noLOS, hasLOS],
        'attacker-1',
        'team-A',
        { q: 5, r: 0 },
        grid,
      );
      expect(result).not.toBeNull();
      expect(result!.spotter.entityId).toBe('has-los');
    });

    it('should filter out sprinting and evading spotters', () => {
      const sprinting = makeSpotter({
        entityId: 'sprinter',
        sprintedThisTurn: true,
      });
      const evading = makeSpotter({
        entityId: 'evader',
        isEvading: true,
      });
      const result = findBestSpotter(
        [sprinting, evading],
        'attacker-1',
        'team-A',
        { q: 5, r: 0 },
        makeClearGrid(),
      );
      expect(result).toBeNull();
    });

    it('should skip airborne aerospace spotters that lack represented spotting gear', () => {
      const airborneAero = makeSpotter({
        entityId: 'airborne-aero',
        isAirborneAerospace: true,
        position: { q: 5, r: -1 },
      });
      const groundSpotter = makeSpotter({
        entityId: 'ground-spotter',
        position: { q: 5, r: 1 },
      });
      const result = findBestSpotter(
        [airborneAero, groundSpotter],
        'attacker-1',
        'team-A',
        { q: 5, r: 0 },
        makeClearGrid(),
      );
      expect(result).not.toBeNull();
      expect(result!.spotter.entityId).toBe('ground-spotter');
    });
  });
});
