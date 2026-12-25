/** The game master corrects a counted battle, and is told first what is lost. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import type { ICorrectableBattlesResponse } from '@/types/campaign/BattleCorrection';
import type { ICampaign } from '@/types/campaign/Campaign';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import {
  correctCountedBattle,
  loadCorrectableBattles,
} from '@/stores/campaign/correctCountedBattle';
import { createCampaign } from '@/types/campaign/Campaign';
import { GameSide } from '@/types/gameplay';

import { BattleCorrectionPanel } from '../BattleCorrectionPanel';
import { GmCampaignPlayerLedgerView } from '../GmCampaignPlayerLedgerView';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/stores/campaign/correctCountedBattle', () => ({
  correctCountedBattle: jest.fn(),
  loadCorrectableBattles: jest.fn(),
}));

const lost = {
  backTo: '3025-01-05T00:00:00.000Z',
  from: '3025-02-09T00:00:00.000Z',
  battleIds: ['later'],
  recountedBattleIds: [],
  balanceChange: -250_000,
  transactions: 7,
  pilots: ['Recruit Rosa'],
  units: [],
  missions: [],
};
const answer = (version: number): ICorrectableBattlesResponse => ({
  version,
  battles: [
    {
      matchId: 'match-1',
      countedOn: '3025-01-05T00:00:00.000Z',
      missionName: 'Hold The Bridge',
      result: {
        winner: GameSide.Opponent,
        companyUnitsDestroyed: 1,
        enemyUnitsDestroyed: 0,
        pilotsKilled: 1,
      },
      units: [
        {
          unitId: 'ours',
          name: 'Locust LCT-1V',
          company: true,
          destroyed: true,
          canSpare: true,
          pilotName: 'Natasha',
          pilotHits: 6,
          pilotHitsBefore: 0,
        },
        {
          unitId: 'theirs',
          name: 'Atlas AS7-D',
          company: false,
          destroyed: false,
          canSpare: true,
          pilotName: null,
          pilotHits: 0,
          pilotHitsBefore: 0,
        },
      ],
      lost,
    },
  ],
});
const campaign: ICampaign = {
  ...createCampaign('Corrected Company', 'mercenary'),
  processedBattleIds: ['match-1', 'later'],
};

beforeEach(() => {
  jest.mocked(loadCorrectableBattles).mockReset().mockResolvedValue(answer(4));
  jest.mocked(correctCountedBattle).mockReset().mockResolvedValue(null);
});

const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it('says what is lost before it sends only what was changed', async () => {
  render(<BattleCorrectionPanel campaign={campaign} />);
  const ask = await screen.findByTestId('battle-correction-ask');
  expect(ask).toBeDisabled();
  choose('Result', 'draw');
  choose('Locust LCT-1V: unit', 'spared');
  choose('Natasha: hits', '2');
  // A choice taken back is not a change.
  choose('Atlas AS7-D: unit', 'destroyed');
  choose('Atlas AS7-D: unit', '');
  expect(ask).toBeDisabled();
  fireEvent.change(screen.getByTestId('battle-correction-reason'), {
    target: { value: 'Wrong table state.' },
  });

  // The campaign was saved again meanwhile: the question uses the new list.
  jest.mocked(loadCorrectableBattles).mockResolvedValue(answer(5));
  fireEvent.click(ask);
  const facts = await screen.findByTestId('battle-correction-loss');
  expect(facts).toHaveTextContent(
    `${formatCampaignDate('3025-02-09')} → ${formatCampaignDate('3025-01-05')}`,
  );
  expect(facts).toHaveTextContent('Later Battles That No Longer Count1');
  expect(facts).toHaveTextContent('Recruit Rosa');
  expect(
    screen.getByText(
      `Everything played since ${formatCampaignDate('3025-01-05')} is lost`,
      { exact: false },
    ),
  ).toBeInTheDocument();
  expect(correctCountedBattle).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('battle-correction-confirm'));
  await waitFor(() =>
    expect(correctCountedBattle).toHaveBeenCalledWith(campaign.id, {
      matchId: 'match-1',
      baseVersion: 5,
      reason: 'Wrong table state.',
      correction: {
        winner: 'draw',
        units: { ours: 'spared' },
        pilotHits: { ours: 2 },
      },
    }),
  );
  await waitFor(() =>
    expect(screen.queryByTestId('battle-correction-loss')).toBeNull(),
  );
});

it('keeps the question open with the reason when the server refuses', async () => {
  jest
    .mocked(correctCountedBattle)
    .mockRejectedValue(new Error('The save before the battle is damaged.'));
  render(<BattleCorrectionPanel campaign={campaign} />);
  await screen.findByTestId('battle-correction-ask');
  choose('Result', 'draw');
  fireEvent.change(screen.getByTestId('battle-correction-reason'), {
    target: { value: 'Wrong.' },
  });
  fireEvent.click(screen.getByTestId('battle-correction-ask'));
  fireEvent.click(await screen.findByTestId('battle-correction-confirm'));
  expect(
    await screen.findByText('The save before the battle is damaged.'),
  ).toBeInTheDocument();
  expect(screen.getByTestId('battle-correction-loss')).toBeInTheDocument();
});

it('asks for no list before a battle has counted', () => {
  render(
    <BattleCorrectionPanel
      campaign={{ ...campaign, processedBattleIds: [] }}
    />,
  );
  expect(screen.getByText(/No battle can be corrected/)).toBeInTheDocument();
  expect(loadCorrectableBattles).not.toHaveBeenCalled();
});

it('shows every player what replaced what', () => {
  const result = answer(1).battles[0].result;
  render(
    <GmCampaignPlayerLedgerView
      campaign={{
        ...campaign,
        battleCorrections: [
          {
            matchId: 'match-1',
            correctedAt: '2026-12-24T20:00:00.000Z',
            reason: 'Wrong table state.',
            before: result,
            after: { ...result, winner: 'draw', pilotsKilled: 0 },
            lost,
          },
        ],
      }}
    />,
  );
  const row = screen.getByTestId('battle-correction-row');
  expect(row).toHaveTextContent('The Enemy Won → Draw pilots killed 1 → 0');
  expect(
    Array.from(row.querySelectorAll('[data-icon-name]'), (icon) =>
      icon.getAttribute('data-icon-name'),
    ),
  ).toEqual(['edit', 'defeat', 'draw', 'pilot', 'destroyed']);
  expect(row).toHaveTextContent('Wrong table state.');
  expect(row).toHaveTextContent('1 later battle no longer counts');
});
