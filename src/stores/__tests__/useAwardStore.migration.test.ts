/**
 * `mekstation-awards` persist migration (row 2.3.13).
 *
 * Awards live in the pilot vault (`IPilot.awards`), so the award store no
 * longer keeps `pilotAwards`. A blob saved before the version bump must load
 * without error, keep its `pilotStats`, and drop `pilotAwards`.
 */

import { createEmptyPilotStats } from '@/types/award';

import { useAwardStore } from '../useAwardStore';

const STORAGE_KEY = 'mekstation-awards';
const PILOT_ID = 'legacy-pilot';

function legacyBlob(): string {
  const stats = createEmptyPilotStats();
  return JSON.stringify({
    state: {
      pilotStats: {
        [PILOT_ID]: { ...stats, combat: { ...stats.combat, totalKills: 4 } },
      },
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
    },
    version: 0,
  });
}

afterEach(() => {
  localStorage.removeItem(STORAGE_KEY);
  useAwardStore.setState({ pilotStats: {} });
});

describe('useAwardStore persist migration', () => {
  it('loads a version 0 blob, keeps pilotStats and drops pilotAwards', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBlob());

    await useAwardStore.persist.rehydrate();

    const state = useAwardStore.getState() as unknown as Record<
      string,
      unknown
    >;
    expect('pilotAwards' in state).toBe(false);
    expect(
      useAwardStore.getState().pilotStats[PILOT_ID].combat.totalKills,
    ).toBe(4);

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!) as {
      state: Record<string, unknown>;
      version: number;
    };
    expect(saved.version).toBe(1);
    expect('pilotAwards' in saved.state).toBe(false);
  });
});
