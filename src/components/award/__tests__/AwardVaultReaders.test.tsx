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

import type { IPilotAward } from '@/types/award';
import type { IPilot, IPilotBattleRecord } from '@/types/pilot';

import { usePilotStore } from '@/stores/usePilotStore';
import { AWARD_CATALOG, getAwardById } from '@/types/award';
import { PilotStatus, PilotType } from '@/types/pilot';

import { AwardDetailModal } from '../AwardDetailModal';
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

function vaultPilot(
  awards: readonly IPilotAward[],
  battleRecords: readonly IPilotBattleRecord[] = [],
): IPilot {
  return {
    id: PILOT_ID,
    name: 'Vault Pilot',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    awards,
    battleRecords,
    createdAt: '3020-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
  };
}

function seedVault(
  awards: readonly IPilotAward[],
  battleRecords: readonly IPilotBattleRecord[] = [],
): void {
  usePilotStore.setState({ pilots: [vaultPilot(awards, battleRecords)] });
}

/** Campaign battle records totalling `kills` kills, one kill a battle. */
function recordsWithKills(kills: number): IPilotBattleRecord[] {
  return Array.from({ length: kills }, (_, i) => ({
    matchId: `match-${i + 1}`,
    campaignId: 'campaign-test',
    contractId: 'contract-test',
    scenarioId: null,
    appliedOn: `3025-06-0${i + 1}T00:00:00.000Z`,
    kills: 1,
    damageDealt: 10,
    damageReceived: 3,
    survived: true,
    result: 'victory' as const,
  }));
}

beforeEach(() => {
  usePilotStore.setState({ pilots: [] });
});

afterEach(() => {
  usePilotStore.setState({ pilots: [] });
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
    seedVault([FIRST_BLOOD], recordsWithKills(2));

    render(<AwardProgress pilotId={PILOT_ID} maxItems={50} />);

    expect(screen.getByText('Warrior')).toBeTruthy();
    expect(screen.queryByText('First Blood')).toBeNull();
  });
});

describe('award progress derives from the vault battle records (T10)', () => {
  it('AwardProgress shows Warrior at 2/3 for records totalling 2 kills, labelled career-wide', () => {
    seedVault([FIRST_BLOOD], recordsWithKills(2));

    render(<AwardProgress pilotId={PILOT_ID} maxItems={50} />);

    expect(
      screen.getByRole('heading', { name: 'Career Award Progress' }),
    ).toBeTruthy();
    const warrior = screen.getByText('Warrior').parentElement!;
    expect(within(warrior).getByText('2/3')).toBeTruthy();
  });

  it('AwardProgress follows a record the vault gains', () => {
    seedVault([FIRST_BLOOD], recordsWithKills(1));
    render(<AwardProgress pilotId={PILOT_ID} maxItems={50} />);
    expect(
      within(screen.getByText('Warrior').parentElement!).getByText('1/3'),
    ).toBeTruthy();

    act(() => {
      seedVault([FIRST_BLOOD], recordsWithKills(2));
    });
    expect(
      within(screen.getByText('Warrior').parentElement!).getByText('2/3'),
    ).toBeTruthy();
  });

  it('a pilot with no records shows the empty state', () => {
    seedVault([]);
    render(<AwardProgress pilotId={PILOT_ID} />);
    expect(screen.getByText('Play games to track award progress')).toBeTruthy();
  });

  it('AwardDetailModal shows 67% career progress toward Warrior', () => {
    seedVault([], recordsWithKills(2));

    render(
      <AwardDetailModal
        award={getAwardById('warrior')!}
        pilotId={PILOT_ID}
        isOpen
        onClose={() => undefined}
      />,
    );

    expect(screen.getByText('Career Progress')).toBeTruthy();
    expect(screen.getByText('67% complete')).toBeTruthy();
    expect(screen.getByText('2 / 3')).toBeTruthy();
  });
});

// Years of service are granted from the campaign's hire date, which the vault
// pilot does not carry, so no count of games stands in for them.
describe('years-of-service awards', () => {
  const fiveYears = getAwardById('five-year-service')!;

  it('are left out of the career progress list', () => {
    seedVault([], recordsWithKills(5));

    render(
      <AwardProgress pilotId={PILOT_ID} maxItems={AWARD_CATALOG.length} />,
    );

    expect(screen.queryByText('Five Years of Service')).toBeNull();
    expect(screen.queryByText('Decade of Service')).toBeNull();
  });

  it('show no progress bar in the detail modal', () => {
    seedVault([], recordsWithKills(5));

    render(
      <AwardDetailModal
        award={fiveYears}
        pilotId={PILOT_ID}
        isOpen
        onClose={() => {}}
      />,
    );

    expect(screen.getByText('5 years of service')).toBeTruthy();
    expect(screen.queryByText('Career Progress')).toBeNull();
    expect(screen.queryByText(/% complete/)).toBeNull();
  });
});
