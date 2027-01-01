/** What the ground panel says where there is no map to show, and why. */
import { fireEvent, render, screen } from '@testing-library/react';

import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { galateaSite } from '@/lib/campaign/encounter/__tests__/contractSite.test-helpers';
import {
  type IMissionBoard,
  mapQuestion,
  missionBoard,
} from '@/lib/campaign/encounter/missionBoard';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';

import { missionMap } from '../missionLaunchPage.helpers';
import { MissionSitePanel } from '../MissionSitePanel';

const show = async (
  more: Partial<React.ComponentProps<typeof MissionSitePanel>>,
  choice: Partial<React.ComponentProps<typeof MissionSitePanel>['choice']> = {},
) => {
  const battle: IContractBattle = {
    id: 'scn-1',
    forceId: 'lance-1',
    role: CombatRole.PATROL,
    enemy: 'Kurita',
    scenarioType: 'probe',
    conditions: {},
    strengthPercent: 100,
    offeredOn: '3025-01-03',
    dueOn: '3025-01-10',
    site: await galateaSite(),
  };
  const answer = (await missionBoard(battle, 4)) as IMissionBoard;
  render(
    <MissionSitePanel
      viewer="guest"
      battle={battle}
      planet="Galatea"
      map={missionMap(battle, null, 4)}
      drawn={{
        made: { question: mapQuestion(battle, 4)!, answer },
        shown: answer,
        drawing: false,
        broke: false,
        retry: jest.fn(),
      }}
      choice={{
        battle,
        ground: null,
        pending: false,
        climates: [],
        map: 'loading',
        ...choice,
      }}
      units={4}
      disabled={false}
      onChange={jest.fn()}
      {...more}
    />,
  );
};

it('names no ground to a guest once the battle has its own map', async () => {
  await show({ battleOpen: true });
  const panel = screen.getByTestId('mission-site');
  expect(panel).toHaveTextContent('The map comes with the battle.');
  expect(panel).not.toHaveTextContent(/Tropical|Plain|River/);
  expect(screen.queryByTestId('map-size')).toBeNull();
});

it('says why a climate cannot be and reads the star map again', async () => {
  const retry = jest.fn();
  await show(
    { viewer: 'host' },
    { refused: 'The star map could not be loaded.', retry },
  );
  expect(
    screen.getByText(
      'The climate stays as offered. The star map could not be loaded.',
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
  expect(retry).toHaveBeenCalledTimes(1);
});

it('keeps the last map in view while the next one is drawn', async () => {
  await show({
    drawn: {
      shown: (await missionBoard(
        { scenarioType: 'probe', conditions: {}, site: await galateaSite() },
        4,
      )) as IMissionBoard,
      drawing: true,
      broke: false,
      retry: jest.fn(),
    },
  });
  expect(screen.getByText('Drawing the map')).toBeInTheDocument();
  expect(screen.getByTestId('map-size')).toBeInTheDocument();
});
