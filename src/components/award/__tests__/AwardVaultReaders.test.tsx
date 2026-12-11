/**
 * The award UI reads the pilot vault.
 *
 * `IPilot.awards` in `usePilotStore` (persisted to SQLite through
 * `/api/pilots`) is the one award record (row 2.3.13). These tests seed the
 * real pilot store, `src/stores/usePilotStore.ts`, with the shape
 * `autoAwardsProcessor.writeAwardGrants` writes (one entry per awardId,
 * `timesEarned` counting repeats) and check every award reader shows it.
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IPilotAward, IPilotStats } from '@/types/award';
import type { IPilot } from '@/types/pilot';

import { useAwardStore } from '@/stores/useAwardStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { AWARD_CATALOG, createEmptyPilotStats } from '@/types/award';
import { PilotStatus, PilotType } from '@/types/pilot';

import { AwardGrid } from '../AwardGrid';
import { AwardProgress } from '../AwardProgress';
import { AwardRibbon } from '../AwardRibbon';

const PILOT_ID = 'vault-pilot-001';

const FIRST_BLOOD: IPilotAward = {
  awardId: 'first-blood',
  earnedAt: '3025-06-01T00:00:00.000Z',
  context: { campaignId: 'campaign-test' },
  timesEarned: 1,
};

function vaultPilot(awards: readonly IPilotAward[]): IPilot {
  return {
    id: PILOT_ID,
    name: 'Vault Pilot',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    awards,
    createdAt: '3020-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
  };
}

function seedVault(awards: readonly IPilotAward[]): void {
  usePilotStore.setState({ pilots: [vaultPilot(awards)] });
}

function statsWithKills(totalKills: number): IPilotStats {
  const empty = createEmptyPilotStats();
  return { ...empty, combat: { ...empty.combat, totalKills } };
}

beforeEach(() => {
  usePilotStore.setState({ pilots: [] });
  useAwardStore.setState({ pilotStats: {}, notifications: [] });
});

afterEach(() => {
  usePilotStore.setState({ pilots: [] });
  useAwardStore.setState({ pilotStats: {}, notifications: [] });
});

describe('award UI reads IPilot.awards from the pilot vault', () => {
  it('AwardGrid shows a vault award as earned and counts it', () => {
    seedVault([FIRST_BLOOD]);

    render(<AwardGrid pilotId={PILOT_ID} />);

    expect(screen.getByText('First Blood')).toBeTruthy();
    const visible = AWARD_CATALOG.filter(
      (award) => !award.secret || award.id === 'first-blood',
    ).length;
    expect(screen.getByText(`1 of ${visible} earned`)).toBeTruthy();
  });

  it('AwardGrid shows nothing earned for a pilot with no vault awards', () => {
    seedVault([]);

    render(<AwardGrid pilotId={PILOT_ID} />);

    expect(screen.queryByText('First Blood')).toBeNull();
    expect(screen.getByText(/^0 of \d+ earned$/)).toBeTruthy();
  });

  it('AwardGrid updates when the pilot list loads and when an award save lands', () => {
    usePilotStore.setState({ pilots: [], isLoading: true });

    render(<AwardGrid pilotId={PILOT_ID} />);
    expect(screen.getByText(/^0 of \d+ earned$/)).toBeTruthy();

    act(() => {
      usePilotStore.setState({ pilots: [vaultPilot([])], isLoading: false });
    });
    expect(screen.getByText(/^0 of \d+ earned$/)).toBeTruthy();

    act(() => {
      seedVault([FIRST_BLOOD]);
    });
    expect(screen.getByText(/^1 of \d+ earned$/)).toBeTruthy();
  });

  it('AwardDetailModal, opened from the grid, shows the vault award as earned', () => {
    seedVault([FIRST_BLOOD]);

    render(<AwardGrid pilotId={PILOT_ID} />);
    fireEvent.click(screen.getByText('First Blood'));

    const heading = screen.getByRole('heading', { name: 'First Blood' });
    expect(heading).toBeTruthy();
    expect(screen.getByText('Award Earned')).toBeTruthy();
    expect(screen.queryByText('Not Yet Earned')).toBeNull();
  });

  it('a stacked vault award (timesEarned 3) shows x3 in the detail modal', () => {
    seedVault([{ ...FIRST_BLOOD, timesEarned: 3 }]);

    render(<AwardGrid pilotId={PILOT_ID} />);
    const visible = AWARD_CATALOG.filter(
      (award) => !award.secret || award.id === 'first-blood',
    ).length;
    // One entry per awardId: a stacked award counts once in the grid.
    expect(screen.getByText(`1 of ${visible} earned`)).toBeTruthy();

    fireEvent.click(screen.getByText('First Blood'));
    const earned = screen.getByText('Award Earned').parentElement!;
    expect(within(earned).getByText('x3')).toBeTruthy();
  });

  it('AwardRibbon shows the vault awards', () => {
    seedVault([FIRST_BLOOD, { ...FIRST_BLOOD, awardId: 'warrior' }]);

    render(<AwardRibbon pilotId={PILOT_ID} />);

    expect(screen.queryByText('No awards')).toBeNull();
    expect(screen.getByTitle('First Blood')).toBeTruthy();
    expect(screen.getByTitle('Warrior')).toBeTruthy();
  });

  describe('west of UTC (America/Los_Angeles)', () => {
    // A host whose default zone is Los Angeles: a date format that names no
    // zone uses it. Jest gives each test file its own copy of process.env, so
    // setting TZ here never reaches Node's zone cache.
    let hostZone: jest.SpyInstance;
    beforeEach(() => {
      const format = Date.prototype.toLocaleDateString;
      hostZone = jest
        .spyOn(Date.prototype, 'toLocaleDateString')
        .mockImplementation(function (this: Date, locales, options) {
          return format.call(this, locales, {
            timeZone: 'America/Los_Angeles',
            ...options,
          });
        });
    });
    afterEach(() => {
      hostZone.mockRestore();
    });

    it('the detail modal shows the stored calendar date, not the day before', () => {
      // The host zone took effect: UTC midnight is still 31 May here.
      expect(
        new Date(FIRST_BLOOD.earnedAt).toLocaleDateString('en-US', {
          day: 'numeric',
        }),
      ).toBe('31');
      seedVault([FIRST_BLOOD]);

      render(<AwardGrid pilotId={PILOT_ID} />);
      fireEvent.click(screen.getByText('First Blood'));

      expect(screen.getByText('June 1, 3025')).toBeTruthy();
      expect(screen.queryByText('May 31, 3025')).toBeNull();
    });
  });

  it('AwardProgress leaves out a non-repeatable award the vault already holds', () => {
    seedVault([FIRST_BLOOD]);
    useAwardStore.setState({ pilotStats: { [PILOT_ID]: statsWithKills(2) } });

    render(<AwardProgress pilotId={PILOT_ID} maxItems={50} />);

    expect(screen.getByText('Warrior')).toBeTruthy();
    expect(screen.queryByText('First Blood')).toBeNull();
  });
});
