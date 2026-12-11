/**
 * The award ribbon and career award progress are mounted on the pilot
 * screens, and every career number there comes from the vault battle records
 * through one fold, `derivePilotStats` (row 2.3.13 PR3a, rulings P5/P6).
 */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import type { IPilotAward } from '@/types/award';
import type { IPilot, IPilotBattleRecord } from '@/types/pilot';

import { AwardProgress, AwardRibbon } from '@/components/award';
import { ToastProvider } from '@/components/shared/Toast';
import PilotRosterPage from '@/pages/gameplay/pilots/index';
import { usePilotStore } from '@/stores/usePilotStore';
import { PilotStatus, PilotType } from '@/types/pilot';

import { PilotOverviewTab } from '../PilotOverviewTab';

jest.mock('next/router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), query: {} }),
}));

const PILOT_ID = 'mount-pilot';

const award = (awardId: string): IPilotAward => ({
  awardId,
  earnedAt: '3025-06-01T00:00:00.000Z',
  context: { campaignId: 'campaign-1' },
  timesEarned: 1,
});

const battle = (
  matchId: string,
  kills: number,
  result: IPilotBattleRecord['result'],
): IPilotBattleRecord => ({
  matchId,
  campaignId: 'campaign-1',
  contractId: 'contract-1',
  scenarioId: null,
  appliedOn: '3025-06-01T00:00:00.000Z',
  kills,
  damageDealt: 10,
  damageReceived: 3,
  survived: true,
  result,
});

/** A persistent pilot whose dead `career` columns disagree with its records. */
function pilot(
  awards: readonly IPilotAward[],
  battleRecords: readonly IPilotBattleRecord[],
): IPilot {
  return {
    id: PILOT_ID,
    name: 'Mount Pilot',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    awards,
    battleRecords,
    career: {
      missionsCompleted: 0,
      victories: 0,
      defeats: 0,
      draws: 0,
      totalKills: 0,
      killRecords: [],
      missionHistory: [],
      xp: 0,
      totalXpEarned: 0,
      rank: 'MechWarrior',
    },
    createdAt: '3020-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
  };
}

const RECORDS = [battle('m-1', 1, 'victory'), battle('m-2', 1, 'defeat')];

afterEach(() => {
  usePilotStore.setState({ pilots: [], isLoading: false, error: null });
});

describe('the pilot list card (T12)', () => {
  function renderList(subject: IPilot): void {
    usePilotStore.setState({
      pilots: [subject],
      isLoading: false,
      error: null,
      showActiveOnly: false,
      searchQuery: '',
      loadPilots: () => Promise.resolve(),
    });
    render(<PilotRosterPage />);
  }

  it('shows the AwardRibbon for a pilot with vault awards, as part of the card link', async () => {
    renderList(pilot([award('first-blood')], []));

    const badge = await screen.findByTitle('First Blood');
    // Inside the card's link, the badges are not separate controls.
    expect(badge.tagName).not.toBe('BUTTON');
    expect(badge.closest('a')?.getAttribute('href')).toBe(
      `/gameplay/pilots/${PILOT_ID}`,
    );
    // The letters are decorative there: they stay out of the link's name,
    // which keeps the pilot's name and the missions and kills line.
    expect(badge.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('shows no ribbon for a pilot with no awards', async () => {
    renderList(pilot([], []));
    await screen.findByText('Mount Pilot');
    expect(screen.queryByText('No awards')).toBeNull();
  });

  it('reads missions and kills from the battle records', async () => {
    renderList(pilot([], RECORDS));
    expect(await screen.findByText('2 missions')).toBeTruthy();
    expect(screen.getByText('2 kills')).toBeTruthy();
  });
});

describe('the pilot page header ribbon (review F2)', () => {
  it('names each award badge button by the award, and it opens a dialog', () => {
    usePilotStore.setState({ pilots: [pilot([award('first-blood')], [])] });
    const onAwardClick = jest.fn();

    render(<AwardRibbon pilotId={PILOT_ID} onAwardClick={onAwardClick} />);

    const badge = screen.getByRole('button', { name: 'First Blood' });
    expect(badge.getAttribute('aria-haspopup')).toBe('dialog');
    fireEvent.click(badge);
    expect(onAwardClick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'first-blood' }),
    );
  });
});

describe('the pilot overview (T10, T12)', () => {
  it('mounts career AwardProgress, and Career Statistics agrees with it on kills', () => {
    const subject = pilot([award('first-blood')], RECORDS);
    usePilotStore.setState({ pilots: [subject] });

    render(
      <ToastProvider>
        <PilotOverviewTab
          pilot={subject}
          pilotId={PILOT_ID}
          onUpdate={() => undefined}
        />
      </ToastProvider>,
    );

    expect(
      screen.getByRole('heading', { name: 'Career Award Progress' }),
    ).toBeTruthy();

    const stat = (label: string): string =>
      screen.getByText(label).parentElement!.textContent!.replace(label, '');
    expect(stat('Total Kills')).toBe('2');
    expect(stat('Missions')).toBe('2');
    expect(stat('Victories')).toBe('1');
    expect(stat('Defeats')).toBe('1');
    expect(stat('Win Rate')).toBe('50%');
    cleanup();

    // The full progress list for the same pilot: Warrior (3 kills) at the
    // card's 2 kills.
    render(<AwardProgress pilotId={PILOT_ID} maxItems={50} />);
    expect(
      within(screen.getByText('Warrior').parentElement!).getByText('2/3'),
    ).toBeTruthy();
  });
});
