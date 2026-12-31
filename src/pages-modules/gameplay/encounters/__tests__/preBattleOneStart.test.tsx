/** The pre-battle page starts one battle at a time, whichever way it is asked. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';

import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import PreBattlePage from '@/pages/gameplay/encounters/[id]/pre-battle';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';

interface ILaunchOptions {
  setIsResolving: (resolving: boolean) => void;
  onRetryChange: (retry: { encounterId: string; mode: string } | null) => void;
}

const mockLaunchBattle = jest.fn();
const mockLaunchSkirmish = jest.fn();
let mockSkirmishLaunching = false;
let mockOptions: ILaunchOptions;

const unit = (unitId: string): ISkirmishUnitSelection => ({
  unitId,
  designation: unitId,
  tonnage: 50,
  bv: 1000,
  pilot: {
    pilotId: `pilot-${unitId}`,
    callsign: unitId,
    gunnery: 4,
    piloting: 5,
  },
});
const mockUnits = {
  playerUnits: [unit('atlas-as7-d'), unit('locust-lct-1v')],
  opponentUnits: [unit('hunchback-hbk-4g'), unit('wasp-wsp-1a')],
};

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: 'enc-1' },
    asPath: '/gameplay/encounters/enc-1/pre-battle',
    push: jest.fn(),
    isReady: true,
  }),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));
jest.mock('@/pages-modules/gameplay/encounters/usePreBattleSkirmish', () => ({
  usePreBattleSkirmish: () => ({
    ...mockUnits,
    isLaunching: mockSkirmishLaunching,
    launchSkirmish: mockLaunchSkirmish,
  }),
}));
jest.mock('@/pages-modules/gameplay/encounters/usePreBattleLaunch', () => ({
  usePreBattleLaunch: (options: ILaunchOptions) => {
    mockOptions = options;
    return mockLaunchBattle;
  },
}));

const force = (forceId: string) => ({
  forceId,
  forceName: forceId,
  totalBV: 1000,
  unitCount: 1,
});
const encounter = {
  id: 'enc-1',
  name: 'Night Raid',
  status: EncounterStatus.Ready,
  playerForce: force('A'),
  opponentForce: force('B'),
  mapConfig: {
    radius: 8,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  },
  victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
  optionalRules: [],
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
};

const MODES = [
  ['auto-resolve-btn', 'auto'],
  ['play-manually-btn', 'interactive'],
  ['simulate-battle-btn', 'spectator'],
] as const;
const skirmish = () => screen.getByTestId('launch-skirmish-btn');
const originalFetch = global.fetch;

async function openPage() {
  const page = render(<PreBattlePage />);
  await screen.findByTestId('play-manually-btn');
  return page;
}

beforeEach(() => {
  mockSkirmishLaunching = false;
  mockLaunchBattle.mockReset();
  mockLaunchSkirmish.mockReset();
  global.fetch = jest.fn(async (url: unknown) => ({
    ok: true,
    status: 200,
    json: async () =>
      String(url) === '/api/encounters'
        ? { encounters: [encounter] }
        : {
            forces: ['A', 'B'].map((id) => ({ id, name: id, assignments: [] })),
            pilots: [],
            units: [],
          },
  })) as never;
});
afterEach(() => {
  global.fetch = originalFetch;
});

it.each(MODES)(
  'refuses %s while a skirmish launches, and offers it again if that failed',
  async (button, mode) => {
    mockSkirmishLaunching = true;
    const page = await openPage();
    expect(screen.getByTestId(button)).toBeDisabled();
    fireEvent.click(screen.getByTestId(button));
    expect(mockLaunchBattle).not.toHaveBeenCalled();
    // The skirmish is what starts, so nothing here claims to be resolving.
    expect(screen.queryByText('Resolving Battle...')).not.toBeInTheDocument();

    mockSkirmishLaunching = false;
    page.rerender(<PreBattlePage />);
    fireEvent.click(screen.getByTestId(button));
    expect(mockLaunchBattle).toHaveBeenCalledWith(mode);
  },
);

it('refuses a skirmish while another battle starts, and offers it again if that failed', async () => {
  await openPage();
  expect(skirmish()).toBeEnabled();
  act(() => mockOptions.setIsResolving(true));
  expect(skirmish()).toBeDisabled();
  expect(skirmish()).toHaveTextContent('Launch Skirmish');
  fireEvent.click(skirmish());
  expect(mockLaunchSkirmish).not.toHaveBeenCalled();

  act(() => mockOptions.setIsResolving(false));
  fireEvent.click(skirmish());
  expect(mockLaunchSkirmish).toHaveBeenCalledTimes(1);
});

it('keeps the retry of an unfinished launch as the only start', async () => {
  await openPage();
  expect(skirmish()).toBeEnabled();
  act(() =>
    mockOptions.onRetryChange({ encounterId: 'enc-1', mode: 'spectator' }),
  );
  expect(skirmish()).toBeDisabled();
  expect(screen.queryByTestId('play-manually-btn')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Retry battle launch'));
  expect(mockLaunchBattle).toHaveBeenCalledWith('spectator');
});
