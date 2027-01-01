import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';

import { requestCoopSettlement } from '@/lib/campaign/coop/requestCoopSettlement';
import { recordCoopBattle } from '@/stores/campaign/coopMissionOutcomes';

import { CoopBattleNotice } from '../CoopBattleNotice';

jest.mock('@/stores/campaign/coopMissionOutcomes', () => ({
  recordCoopBattle: jest.fn(),
}));

jest.mock('@/lib/campaign/coop/requestCoopSettlement', () => ({
  requestCoopSettlement: jest.fn(),
}));

const onRecorded = jest.fn(async () => undefined);

function show(battle: Partial<CoopBattle>, isHost: boolean): void {
  render(
    <CoopBattleNotice
      campaignId="camp"
      sessionId="session"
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
    .mocked(recordCoopBattle)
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
  const picked = expect.objectContaining({
    missionId: 'raid',
    matchId: 'coop-1',
  });
  expect(jest.mocked(recordCoopBattle).mock.calls).toEqual([
    ['camp', picked],
    ['camp', picked],
  ]);
});

it('tells the host that a withdrawn result does not count', async () => {
  onRecorded.mockClear();
  jest.mocked(recordCoopBattle).mockResolvedValueOnce('withdrawn');
  show({ state: 'result-pending' }, true);
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Record Result' })),
  );
  expect(screen.getByRole('alert')).toHaveTextContent(
    'The game master withdrew this result',
  );
  expect(onRecorded).toHaveBeenCalledTimes(1);
});

it('gives a guest no button for a pending result', () => {
  show({ state: 'result-pending' }, false);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('tells everybody how far the computer is, and lets nobody in', () => {
  show(
    {
      encounterId: 'enc-1',
      settlement: {
        state: 'running',
        step: 'fighting',
        turn: 4,
        turnLimit: 20,
      },
    },
    true,
  );
  expect(screen.getByRole('status')).toHaveTextContent('Turn 4 of at most 20');
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('settles a stopped settlement again for the host, and says why it cannot', async () => {
  jest
    .mocked(requestCoopSettlement)
    .mockRejectedValueOnce(new Error('Orders have already been given.'))
    .mockResolvedValueOnce(undefined);
  onRecorded.mockClear();
  show({ encounterId: 'enc-1', settlement: { state: 'interrupted' } }, true);
  expect(screen.getByTestId('coop-battle-raid')).toHaveTextContent(
    'The server stopped while it was settling this battle.',
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Settle Without Playing' }),
  );
  const confirm = screen.getByRole('button', { name: 'Settle Battle' });
  await act(async () => fireEvent.click(confirm));
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Orders have already been given.',
  );
  expect(onRecorded).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(confirm));
  expect(requestCoopSettlement).toHaveBeenLastCalledWith('session', 'coop-1');
  expect(onRecorded).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('offers settling to the host alone, and not once orders were given', () => {
  const settle = { name: 'Settle Without Playing' };
  show({ encounterId: 'enc-1', settlement: { state: 'open' } }, false);
  expect(screen.queryByRole('button', settle)).not.toBeInTheDocument();
  cleanup();
  show({ encounterId: 'enc-1' }, true);
  expect(screen.queryByRole('button', settle)).not.toBeInTheDocument();
});
