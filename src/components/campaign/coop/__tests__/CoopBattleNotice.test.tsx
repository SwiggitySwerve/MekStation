import { act, fireEvent, render, screen } from '@testing-library/react';

import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';

import { recordCoopMissionOutcome } from '@/stores/campaign/coopMissionOutcomes';

import { CoopBattleNotice } from '../CoopBattleNotice';

jest.mock('@/stores/campaign/coopMissionOutcomes', () => ({
  recordCoopMissionOutcome: jest.fn(),
}));

const onRecorded = jest.fn(async () => undefined);

function show(battle: Partial<CoopBattle>, isHost: boolean): void {
  render(
    <CoopBattleNotice
      campaignId="camp"
      battle={{
        matchId: 'coop-1',
        missionId: 'raid',
        scenarioId: 'battle-2',
        state: 'fighting',
        ...battle,
      }}
      isHost={isHost}
      onRecorded={onRecorded}
    />,
  );
}

it('leads every member back into a running battle', () => {
  show({ encounterId: 'enc-1' }, false);
  expect(screen.getByRole('link', { name: 'Open Battle' })).toHaveAttribute(
    'href',
    '/gameplay/encounters/enc-1?campaignId=camp&missionId=raid',
  );
});

it('offers only the host to resume a launch that was cut short', () => {
  show({}, true);
  expect(screen.getByRole('link', { name: 'Resume Launch' })).toHaveAttribute(
    'href',
    '/gameplay/campaigns/camp/missions/raid/launch?battle=battle-2',
  );
});

it('gives a guest no link to a battle without an encounter', () => {
  show({}, false);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

it('lets the host record a pending result, and says why it failed', async () => {
  jest
    .mocked(recordCoopMissionOutcome)
    .mockRejectedValueOnce(new Error('Your co-op sign-in is missing.'))
    .mockResolvedValueOnce('recorded');
  show({ state: 'result-pending' }, true);
  const button = screen.getByRole('button', { name: 'Record Result' });
  await act(async () => fireEvent.click(button));
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Your co-op sign-in is missing.',
  );
  expect(onRecorded).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(button));
  expect(onRecorded).toHaveBeenCalledTimes(1);
});

it('gives a guest no button for a pending result', () => {
  show({ state: 'result-pending' }, false);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
