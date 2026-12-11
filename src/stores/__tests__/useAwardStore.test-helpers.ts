/**
 * Award Store Tests
 *
 * Tests for the useAwardStore Zustand store: pilot statistics, award
 * criteria checks and award notifications. Earned awards live in the pilot
 * vault (`IPilot.awards`), not in this store.
 */

import { act, renderHook } from '@testing-library/react';

import { CriteriaType, getAwardById, AWARD_CATALOG } from '@/types/award';

import { useAwardStore } from '../useAwardStore';

// =============================================================================
// Test Utilities
// =============================================================================

const TEST_PILOT_ID = 'test-pilot-001';
const TEST_PILOT_ID_2 = 'test-pilot-002';

/**
 * Reset store state between tests
 */
function resetStore() {
  // Clear all data
  useAwardStore.setState({
    pilotStats: {},
    notifications: [],
    isLoading: false,
    error: null,
  });
}

// =============================================================================
// Test Suite
// =============================================================================

describe('useAwardStore', () => {
  beforeEach(() => {
    resetStore();
  });

  // ===========================================================================
  // Pilot Stats
  // ===========================================================================

  describe('Pilot Statistics', () => {
    it('should create empty stats for a new pilot', () => {
      const { result } = renderHook(() => useAwardStore());

      let stats: ReturnType<typeof result.current.getPilotStats>;
      act(() => {
        stats = result.current.getPilotStats(TEST_PILOT_ID);
      });

      expect(stats!.combat.totalKills).toBe(0);
      expect(stats!.combat.totalDamageDealt).toBe(0);
      expect(stats!.career.missionsCompleted).toBe(0);
      expect(stats!.career.gamesPlayed).toBe(0);
    });

    it('should return existing stats for a pilot', () => {
      const { result } = renderHook(() => useAwardStore());

      act(() => {
        result.current.updateCombatStats(TEST_PILOT_ID, { totalKills: 5 });
      });

      let stats: ReturnType<typeof result.current.getPilotStats>;
      act(() => {
        stats = result.current.getPilotStats(TEST_PILOT_ID);
      });

      expect(stats!.combat.totalKills).toBe(5);
    });

    it('should update combat stats', () => {
      const { result } = renderHook(() => useAwardStore());

      act(() => {
        result.current.updateCombatStats(TEST_PILOT_ID, {
          totalKills: 10,
          maxKillsInMission: 3,
          totalDamageDealt: 500,
        });
      });

      const stats = result.current.getPilotStats(TEST_PILOT_ID);
      expect(stats.combat.totalKills).toBe(10);
      expect(stats.combat.maxKillsInMission).toBe(3);
      expect(stats.combat.totalDamageDealt).toBe(500);
    });

    it('should update career stats', () => {
      const { result } = renderHook(() => useAwardStore());

      act(() => {
        result.current.updateCareerStats(TEST_PILOT_ID, {
          missionsCompleted: 15,
          consecutiveSurvival: 10,
          gamesPlayed: 20,
        });
      });

      const stats = result.current.getPilotStats(TEST_PILOT_ID);
      expect(stats.career.missionsCompleted).toBe(15);
      expect(stats.career.consecutiveSurvival).toBe(10);
      expect(stats.career.gamesPlayed).toBe(20);
    });

    it('should track multiple pilots independently', () => {
      const { result } = renderHook(() => useAwardStore());

      act(() => {
        result.current.updateCombatStats(TEST_PILOT_ID, { totalKills: 5 });
        result.current.updateCombatStats(TEST_PILOT_ID_2, { totalKills: 10 });
      });

      expect(
        result.current.getPilotStats(TEST_PILOT_ID).combat.totalKills,
      ).toBe(5);
      expect(
        result.current.getPilotStats(TEST_PILOT_ID_2).combat.totalKills,
      ).toBe(10);
    });

    it('should reset survival streak explicitly', () => {
      const { result } = renderHook(() => useAwardStore());

      act(() => {
        result.current.updateCareerStats(TEST_PILOT_ID, {
          consecutiveSurvival: 2,
        });
      });

      expect(
        result.current.getPilotStats(TEST_PILOT_ID).career.consecutiveSurvival,
      ).toBe(2);

      act(() => {
        result.current.resetSurvivalStreak(TEST_PILOT_ID);
      });

      expect(
        result.current.getPilotStats(TEST_PILOT_ID).career.consecutiveSurvival,
      ).toBe(0);
    });
  });

  // ===========================================================================
  // Award Criteria
  // ===========================================================================

  describe('Award Criteria', () => {
    it('should check award criteria correctly', () => {
      const { result } = renderHook(() => useAwardStore());
      const firstBlood = getAwardById('first-blood')!;

      // Before any kills
      let checkResult = result.current.checkAwardCriteria(
        TEST_PILOT_ID,
        firstBlood,
      );
      expect(checkResult.earned).toBe(false);
      expect(checkResult.progress.current).toBe(0);
      expect(checkResult.progress.target).toBe(1);

      // After one kill
      act(() => {
        result.current.updateCombatStats(TEST_PILOT_ID, { totalKills: 1 });
      });

      checkResult = result.current.checkAwardCriteria(
        TEST_PILOT_ID,
        firstBlood,
      );
      expect(checkResult.earned).toBe(true);
      expect(checkResult.progress.percentage).toBe(100);
    });
  });

  // ===========================================================================
  // Notifications
  // ===========================================================================

  describe('Notifications', () => {
    it('should add a notification', () => {
      const { result } = renderHook(() => useAwardStore());
      const award = getAwardById('first-blood')!;

      act(() => {
        result.current.addNotification(award, TEST_PILOT_ID, 'Test Pilot');
      });

      const notifications = result.current.getActiveNotifications();
      expect(notifications.length).toBe(1);
      expect(notifications[0].award.id).toBe('first-blood');
      expect(notifications[0].pilotId).toBe(TEST_PILOT_ID);
      expect(notifications[0].pilotName).toBe('Test Pilot');
      expect(notifications[0].dismissed).toBe(false);
    });

    it('should dismiss a notification', () => {
      const { result } = renderHook(() => useAwardStore());
      const award = getAwardById('first-blood')!;

      act(() => {
        result.current.addNotification(award, TEST_PILOT_ID, 'Test Pilot');
      });

      const notificationId = result.current.notifications[0].id;

      act(() => {
        result.current.dismissNotification(notificationId);
      });

      expect(result.current.getActiveNotifications().length).toBe(0);
      expect(result.current.notifications[0].dismissed).toBe(true);
    });

    it('should allow dismissing notifications individually', () => {
      const { result } = renderHook(() => useAwardStore());
      const award1 = getAwardById('first-blood')!;
      const award2 = getAwardById('recruit')!;

      act(() => {
        result.current.addNotification(award1, 'pilot-1', 'Pilot 1');
        result.current.addNotification(award2, 'pilot-2', 'Pilot 2');
      });

      let notifications = result.current.getActiveNotifications();
      expect(notifications.length).toBe(2);

      act(() => {
        result.current.dismissNotification(notifications[0].id);
      });

      notifications = result.current.getActiveNotifications();
      expect(notifications.length).toBe(1);
      expect(notifications[0].pilotId).toBe('pilot-2');
    });

    it('should clear all notifications', () => {
      const { result } = renderHook(() => useAwardStore());
      const award1 = getAwardById('first-blood')!;
      const award2 = getAwardById('warrior')!;

      act(() => {
        result.current.addNotification(award1, TEST_PILOT_ID, 'Pilot 1');
        result.current.addNotification(award2, TEST_PILOT_ID_2, 'Pilot 2');
      });

      expect(result.current.notifications.length).toBe(2);

      act(() => {
        result.current.clearNotifications();
      });

      expect(result.current.notifications.length).toBe(0);
    });
  });

  // ===========================================================================
  // Error Handling
  // ===========================================================================

  describe('Error Handling', () => {
    it('should clear errors', () => {
      const { result } = renderHook(() => useAwardStore());

      act(() => {
        useAwardStore.setState({ error: 'Something went wrong' });
      });

      expect(result.current.error).toBe('Something went wrong');

      act(() => {
        result.current.clearError();
      });

      expect(result.current.error).toBeNull();
    });
  });

  // ===========================================================================
  // Data Reset
  // ===========================================================================

  describe('Data Reset', () => {
    it('should reset all data for a pilot', () => {
      const { result } = renderHook(() => useAwardStore());

      act(() => {
        result.current.updateCombatStats(TEST_PILOT_ID, { totalKills: 5 });
      });

      expect(
        result.current.getPilotStats(TEST_PILOT_ID).combat.totalKills,
      ).toBe(5);

      act(() => {
        result.current.resetPilotData(TEST_PILOT_ID);
      });

      // Should have empty stats (recreated on access)
      expect(
        result.current.getPilotStats(TEST_PILOT_ID).combat.totalKills,
      ).toBe(0);
    });

    it('should not affect other pilots when resetting', () => {
      const { result } = renderHook(() => useAwardStore());

      act(() => {
        result.current.updateCombatStats(TEST_PILOT_ID, { totalKills: 5 });
        result.current.updateCombatStats(TEST_PILOT_ID_2, { totalKills: 10 });
      });

      act(() => {
        result.current.resetPilotData(TEST_PILOT_ID);
      });

      // Pilot 2 should be unaffected
      expect(
        result.current.getPilotStats(TEST_PILOT_ID_2).combat.totalKills,
      ).toBe(10);
    });
  });

  // ===========================================================================
  // Award Catalog Integration
  // ===========================================================================

  describe('Award Catalog Integration', () => {
    it('should have a valid award catalog', () => {
      expect(AWARD_CATALOG.length).toBeGreaterThan(0);

      // All awards should have required fields
      for (const award of AWARD_CATALOG) {
        expect(award.id).toBeTruthy();
        expect(award.name).toBeTruthy();
        expect(award.criteria).toBeDefined();
        expect(award.criteria.threshold).toBeGreaterThan(0);
      }
    });

    it('should find awards by ID', () => {
      const award = getAwardById('first-blood');
      expect(award).toBeDefined();
      expect(award?.name).toBe('First Blood');
    });

    it('should evaluate all criteria types', () => {
      // Test each criteria type has at least one award
      const criteriaTypes = new Set(AWARD_CATALOG.map((a) => a.criteria.type));

      expect(criteriaTypes.has(CriteriaType.TotalKills)).toBe(true);
      expect(criteriaTypes.has(CriteriaType.MissionsCompleted)).toBe(true);
      expect(criteriaTypes.has(CriteriaType.CampaignsCompleted)).toBe(true);
      expect(criteriaTypes.has(CriteriaType.ConsecutiveSurvival)).toBe(true);
      expect(criteriaTypes.has(CriteriaType.GamesPlayed)).toBe(true);
    });
  });
});
