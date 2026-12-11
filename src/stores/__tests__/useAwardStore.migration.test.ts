/**
 * `mekstation-awards` persist migration (row 2.3.13).
 *
 * Awards live in the pilot vault (`IPilot.awards`), and a pilot's stats
 * derive from its vault battle records (`IPilot.battleRecords`), so the award
 * store keeps neither `pilotAwards` (dropped at version 1) nor `pilotStats`
 * (dropped at version 2). Nothing in production wrote either, so an old blob
 * loses no real data.
 */

import { createEmptyPilotStats } from '@/types/award';

import { useAwardStore } from '../useAwardStore';

const STORAGE_KEY = 'mekstation-awards';
const PILOT_ID = 'legacy-pilot';

function legacyBlob(version: number): string {
  const stats = createEmptyPilotStats();
  return JSON.stringify({
    state: {
      pilotStats: {
        [PILOT_ID]: { ...stats, combat: { ...stats.combat, totalKills: 4 } },
      },
      ...(version < 1
        ? {
            pilotAwards: {
              [PILOT_ID]: [
                {
                  awardId: 'first-blood',
                  earnedAt: '2026-01-01T00:00:00.000Z',
                  context: {},
                  timesEarned: 1,
                },
              ],
            },
          }
        : {}),
    },
    version,
  });
}

afterEach(() => {
  localStorage.removeItem(STORAGE_KEY);
});

describe('useAwardStore persist migration', () => {
  it.each([0, 1])(
    'T11: a version %i blob loads at version 2 without pilotStats or pilotAwards',
    async (version) => {
      localStorage.setItem(STORAGE_KEY, legacyBlob(version));

      await useAwardStore.persist.rehydrate();

      const state = useAwardStore.getState() as unknown as Record<
        string,
        unknown
      >;
      expect('pilotAwards' in state).toBe(false);
      expect('pilotStats' in state).toBe(false);
      expect(useAwardStore.getState().notifications).toEqual([]);

      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!) as {
        state: Record<string, unknown>;
        version: number;
      };
      expect(saved.version).toBe(2);
      expect(saved.state).toEqual({});
    },
  );
});
