/** What the ground panel says where there is no map to show, and why. */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';

import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { galateaSite } from '@/lib/campaign/encounter/__tests__/contractSite.test-helpers';
import { generatedBoard } from '@/lib/campaign/encounter/generatedBoard';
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
  const drawn = {
    made: { question: mapQuestion(battle, 4)!, answer },
    shown: answer,
    drawing: false,
    broke: false,
    retry: jest.fn(),
  };
  const panel = (change?: string) => (
    <MissionSitePanel
      viewer="guest"
      battle={battle}
      planet="Galatea"
      map={missionMap(battle, null, 4)}
      drawn={{ ...drawn, change }}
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
    />
  );
  const { rerender } = render(panel());
  return { change: (words: string) => rerender(panel(words)) };
};

it('names no ground to a guest once the battle has its own map', async () => {
  await show({ battleOpen: true });
  const panel = screen.getByTestId('mission-site');
  expect(panel).toHaveTextContent('The map comes with the battle.');
  expect(panel).not.toHaveTextContent(/Tropical|Plain|River/);
  expect(screen.queryByTestId('map-size')).toBeNull();
});

it('says when the town is missing on the map drawn, and only there', async () => {
  const site = await galateaSite();
  const dropped = 'The town did not fit, so the map has no buildings.';
  const { board, origin } = generatedBoard({
    site: site.profile,
    seed: site.seed,
    radius: 8,
  })!;
  const drawn = {
    shown: { board, origin, dropped },
    drawing: false,
    broke: false,
    retry: jest.fn(),
  };
  await show({ drawn });
  expect(screen.getByText(dropped)).toBeVisible();
  cleanup();
  await show({ drawn, hostGround: 'Light Woods' });
  expect(screen.queryByText(dropped)).toBeNull();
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

it('keeps the climate among the fixed values where the planet has no other', async () => {
  await show(
    { viewer: 'host' },
    {
      offeredClimate: 'tropical',
      climates: [
        { value: 'tropical' },
        { value: 'frozen', reason: 'It is never that cold here.' },
      ],
    },
  );
  const climate = screen.getByText('Tropical, 35 °C');
  expect(within(climate).getByRole('img', { name: 'Locked' })).toBeVisible();
  expect(screen.queryByRole('combobox', { name: /^Climate/ })).toBeNull();
});

it('announces why the map changed in an area that was there before', async () => {
  const view = await show({});
  const area = screen
    .getByTestId('mission-site')
    .querySelector('[aria-live="polite"]')!;
  expect(area).toBeEmptyDOMElement();
  view.change('The climate is Frozen now.');
  expect(screen.getByText('The climate is Frozen now.').parentElement).toBe(
    area,
  );
  view.change('The map is larger now: 9 units need more room.');
  expect(screen.getByText(/^The map is larger/).parentElement).toBe(area);
});

it('says that a map opened before could not be read, and reads it again', async () => {
  const retry = jest.fn();
  await show({
    viewer: 'solo',
    drawn: { drawing: false, broke: false, retry: jest.fn() },
    kept: { reading: false, failed: true, retry },
  });
  expect(
    screen.getByText(
      'You opened this battle before, and its map could not be read.',
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
  expect(retry).toHaveBeenCalledTimes(1);
});
