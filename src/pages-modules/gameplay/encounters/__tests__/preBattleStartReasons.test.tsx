/** The pre-battle page says which battle starts, and why another cannot. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import PreBattlePage from '@/pages/gameplay/encounters/[id]/pre-battle';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
  type IUpdateEncounterInput,
} from '@/types/encounter';

interface ILaunchOptions {
  setIsResolving: (resolving: boolean) => void;
  onRetryChange: (retry: { encounterId: string; mode: string } | null) => void;
  showToast: (toast: {
    message: string;
    variant: 'success' | 'error';
    action?: { label: string; onClick: () => void };
  }) => void;
}

const mockLaunchBattle = jest.fn();
const mockLaunchSkirmish = jest.fn();
const mockToast = jest.fn();
let mockSkirmishLaunching = false;
let mockShown = 'enc-1';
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
const PICKED = {
  playerUnits: [unit('atlas-as7-d')],
  opponentUnits: [unit('wasp-wsp-1a')],
};
let mockUnits: {
  playerUnits: ISkirmishUnitSelection[];
  opponentUnits: ISkirmishUnitSelection[];
};

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: mockShown },
    asPath: `/gameplay/encounters/${mockShown}/pre-battle`,
    push: jest.fn(),
    isReady: true,
  }),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockToast }),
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
const encounterOf = (id: string): IEncounter => ({
  id,
  name: id,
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
});

const STARTING = 'A battle is starting. Another cannot start meanwhile.';
const SAVING = 'A battle can start once your change is saved.';
const RETRY_FIRST = 'Retry the battle below first.';
const MODES = [
  ['auto-resolve-btn', 'auto', 'Resolving Battle...'],
  ['play-manually-btn', 'interactive', 'Starting Battle...'],
  ['simulate-battle-btn', 'spectator', 'Starting Battle...'],
] as const;
const MODE_BUTTONS = MODES.map(([button]) => button);

let stored: IEncounter[];
let waiting: (() => void)[];
const originalFetch = global.fetch;
const originalScroll = Element.prototype.scrollIntoView;
const scrolledTo = jest.fn();

const start = (id: string) => screen.getByTestId(id);
const skirmish = () => start('launch-skirmish-btn');
const launchError = () => screen.queryByTestId('pre-battle-launch-error');
const fail = (message: string) =>
  act(() => mockOptions.showToast({ message, variant: 'error' }));

/** Off, and described by a reason that is on the screen. */
function expectRefused(buttons: readonly string[], reason: string) {
  for (const id of buttons) {
    expect(start(id)).toBeDisabled();
    expect(start(id)).toHaveAccessibleDescription(reason);
  }
}

async function openPage() {
  const page = render(<PreBattlePage />);
  await screen.findByTestId('pre-battle-page');
  return page;
}

beforeEach(() => {
  mockSkirmishLaunching = false;
  mockShown = 'enc-1';
  mockUnits = PICKED;
  mockLaunchBattle.mockReset();
  mockLaunchSkirmish.mockReset();
  mockToast.mockReset();
  scrolledTo.mockReset();
  waiting = [];
  stored = [encounterOf('enc-1'), encounterOf('enc-2')];
  Element.prototype.scrollIntoView = function scrollIntoView() {
    scrolledTo(this);
  };
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      await new Promise<void>((resolve) => waiting.push(resolve));
      const patch = JSON.parse(String(init.body)) as IUpdateEncounterInput;
      stored[0] = { ...stored[0], ...patch } as IEncounter;
    }
    return {
      ok: true,
      status: 200,
      json: async () =>
        String(url) === '/api/encounters'
          ? { encounters: stored }
          : {
              success: true,
              forces: ['A', 'B'].map((id) => ({
                id,
                name: id,
                assignments: [],
              })),
              pilots: [],
              units: [],
            },
    };
  }) as never;
});
afterEach(() => {
  global.fetch = originalFetch;
  Element.prototype.scrollIntoView = originalScroll;
});

it.each(MODES)(
  'shows %s as the battle that starts, and no other',
  async (button, mode, progress) => {
    await openPage();
    for (const id of MODE_BUTTONS) expect(start(id)).toBeEnabled();
    fireEvent.click(start(button));
    expect(mockLaunchBattle.mock.calls).toEqual([[mode]]);
    act(() => mockOptions.setIsResolving(true));

    expect(start(button)).toHaveTextContent(progress);
    for (const other of MODE_BUTTONS.filter((id) => id !== button))
      expect(start(other)).not.toHaveTextContent(/(Resolving|Starting) Battle/);
    expectRefused([...MODE_BUTTONS, 'launch-skirmish-btn'], STARTING);

    act(() => mockOptions.setIsResolving(false));
    expect(screen.queryByText(STARTING)).not.toBeInTheDocument();
    expect(start(button)).not.toHaveTextContent(progress);
  },
);

it('says why nothing else can start while a skirmish does', async () => {
  mockSkirmishLaunching = true;
  await openPage();
  expect(skirmish()).toHaveTextContent('Launching…');
  expectRefused([...MODE_BUTTONS, 'launch-skirmish-btn'], STARTING);
  const load = screen.getByRole('button', { name: 'Load MegaMek Board' });
  expect(load).toBeDisabled();
  expect(load.closest('fieldset')).toHaveAccessibleDescription(STARTING);
  // On a phone the reason beside it wraps, never the button.
  expect(load).toHaveClass('whitespace-nowrap');
  expect(load.closest('fieldset')).toHaveClass('min-w-min');
  expect(load.closest('fieldset')).not.toHaveClass('min-w-0');
});

it('says once what both sides share, and names the choices of each', async () => {
  mockUnits = { playerUnits: [], opponentUnits: [] };
  await openPage();
  expect(screen.getAllByText(/Capital ships are read-only\./)).toHaveLength(1);
  for (const [side, title] of [
    ['player', 'Player Force Roster'],
    ['opponent', 'Opponent Force Roster'],
  ]) {
    const picker = within(start(`${side}-unit-picker`));
    for (const name of [
      `Unit family for ${title}`,
      `Filter by weight class for ${title}`,
    ])
      expect(picker.getByRole('combobox', { name })).toBeEnabled();
    expect(
      picker.getByRole('checkbox', { name: '3D Models Only' }),
    ).toBeEnabled();
  }
});

it('says that a change is still being saved', async () => {
  await openPage();
  await act(async () => {
    fireEvent.change(screen.getByTestId('map-radius-select'), {
      target: { value: '12' },
    });
  });
  expectRefused([...MODE_BUTTONS, 'launch-skirmish-btn'], SAVING);
  await act(async () => waiting.shift()?.());
  expect(start('play-manually-btn')).toBeEnabled();
  expect(skirmish()).toBeEnabled();
  expect(screen.queryByText(SAVING)).not.toBeInTheDocument();
});

it('names what a skirmish still needs beside its button, without a change of words while saving', async () => {
  mockUnits = { ...PICKED, opponentUnits: [] };
  await openPage();
  const needs = 'Opponent force is empty — pick at least one unit';
  expectRefused(['launch-skirmish-btn'], needs);
  expect(start('skirmish-validation-error')).toHaveTextContent(needs);
  await act(async () => {
    fireEvent.change(screen.getByTestId('map-radius-select'), {
      target: { value: '12' },
    });
  });
  expectRefused(['launch-skirmish-btn'], needs);
  await act(async () => waiting.shift()?.());
});

it('says an error once, on the page and in view, until the next start', async () => {
  await openPage();
  fail('Encounter not found');
  expect(launchError()).toHaveTextContent('Encounter not found');
  expect(mockToast).not.toHaveBeenCalled();
  expect(scrolledTo).toHaveBeenCalledTimes(1);
  expect(scrolledTo.mock.calls[0][0]).toContainElement(launchError());

  fireEvent.click(start('play-manually-btn'));
  expect(launchError()).not.toBeInTheDocument();

  fail('Encounter not found');
  expect(scrolledTo).toHaveBeenCalledTimes(2);
  fireEvent.click(skirmish());
  expect(launchError()).not.toBeInTheDocument();
  expect(mockLaunchSkirmish).toHaveBeenCalledTimes(1);

  act(() => mockOptions.showToast({ message: 'Opened', variant: 'success' }));
  expect(mockToast).toHaveBeenCalledWith({
    message: 'Opened',
    variant: 'success',
  });
});

it('keeps the way out of an error on the page', async () => {
  await openPage();
  const onClick = jest.fn();
  act(() =>
    mockOptions.showToast({
      message: 'Unsaved changes',
      variant: 'error',
      action: { label: 'Open Campaign Save', onClick },
    }),
  );
  fireEvent.click(
    within(launchError()!).getByRole('button', { name: 'Open Campaign Save' }),
  );
  expect(onClick).toHaveBeenCalledTimes(1);
});

it('sends the player to the retry of a battle that may have started', async () => {
  await openPage();
  act(() =>
    mockOptions.onRetryChange({ encounterId: 'enc-1', mode: 'spectator' }),
  );
  expectRefused(['launch-skirmish-btn'], RETRY_FIRST);
  const retry = screen.getByRole('button', { name: 'Retry battle launch' });
  fireEvent.click(retry);
  expect(mockLaunchBattle).toHaveBeenCalledWith('spectator');
  act(() => mockOptions.setIsResolving(true));
  expect(retry).toBeDisabled();
  expectRefused(['launch-skirmish-btn'], STARTING);
});

it("does not show another encounter's battle as this one's", async () => {
  const page = await openPage();
  fireEvent.click(start('play-manually-btn'));
  act(() => mockOptions.setIsResolving(true));
  mockShown = 'enc-2';
  page.rerender(<PreBattlePage />);
  expect(start('play-manually-btn')).toHaveTextContent('Play Manually');
  expectRefused(MODE_BUTTONS, STARTING);
});

it.each([
  ['playerForce', 'This encounter has no player force yet'],
  ['opponentForce', 'This encounter has no opponent force yet'],
  [undefined, 'This encounter has no forces yet'],
] as const)('names the missing %s and leads to it', async (only, words) => {
  stored[0] = {
    ...stored[0],
    ...(only !== 'opponentForce' && { playerForce: undefined }),
    ...(only !== 'playerForce' && { opponentForce: undefined }),
  } as IEncounter;
  await openPage();
  expect(screen.queryByTestId('mode-selection')).not.toBeInTheDocument();
  const missing = screen.getByTestId('pre-battle-forces-missing');
  expect(missing).toHaveTextContent(words);
  expect(
    within(missing).getByRole('link', { name: 'Choose Forces' }),
  ).toHaveAttribute('href', '/gameplay/encounters/enc-1');
});

it('says once that a networked battle is a preview, and why it is off', async () => {
  await openPage();
  const networked = start('networked-1v1-btn');
  expect(within(networked).getAllByText('Preview')).toHaveLength(1);
  expect(networked).toBeDisabled();
  expect(networked).toHaveAccessibleDescription(/lobbies can't connect/);
});
