/**
 * Award Store Tests
 *
 * Tests for the useAwardStore Zustand store (award notifications) and the
 * award criteria check. Earned awards live in the pilot vault
 * (`IPilot.awards`) and pilot stats derive from its battle records, not from
 * this store.
 */

import { act, renderHook } from '@testing-library/react';

import { derivePilotStats } from '@/lib/campaign/awards/derivePilotStats';
import { CriteriaType, getAwardById, AWARD_CATALOG } from '@/types/award';

import { checkAwardCriteria } from '../awardStoreUtils';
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
    notifications: [],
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
  // Award Criteria
  // ===========================================================================

  describe('Award Criteria', () => {
    it('checks award criteria against stats derived from battle records', () => {
      const firstBlood = getAwardById('first-blood')!;

      // Before any kills
      let checkResult = checkAwardCriteria(derivePilotStats([]), firstBlood);
      expect(checkResult.earned).toBe(false);
      expect(checkResult.progress.current).toBe(0);
      expect(checkResult.progress.target).toBe(1);

      // After one kill
      checkResult = checkAwardCriteria(
        derivePilotStats([
          {
            matchId: 'match-1',
            campaignId: 'campaign-1',
            contractId: null,
            scenarioId: 'scenario-1',
            appliedOn: '3025-06-01T00:00:00.000Z',
            kills: 1,
            damageDealt: 10,
            damageReceived: 0,
            survived: true,
            result: 'victory',
          },
        ]),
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
