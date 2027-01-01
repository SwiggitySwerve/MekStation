/**
 * What the pre-battle page offers when something is missing or went wrong: the
 * way on, and nothing that cannot work. The launch of the encounter's battle is
 * the real one.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import type { IBattleToast } from '@/pages-modules/gameplay/encounters/openCampaignConflict';

import { prepareEncounterBattle } from '@/pages-modules/gameplay/encounters/prepareEncounterBattle';
import PreBattlePage from '@/pages/gameplay/encounters/[id]/pre-battle';
import { useForceStore } from '@/stores/useForceStore';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  EncounterStatus,
  ScenarioTemplateType,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';

let mockShown: string;
interface ISkirmishOptions {
  readonly showToast: (toast: IBattleToast) => void;
}
let mockSkirmish: ISkirmishOptions;
const mockPush = jest.fn(async (_href: string) => true);
const mockToast = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: mockShown },
    asPath: `/gameplay/encounters/${mockShown}/pre-battle`,
    push: mockPush,
    isReady: true,
  }),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockToast }),
}));
jest.mock('@/pages-modules/gameplay/encounters/prepareEncounterBattle', () => ({
  prepareEncounterBattle: jest.fn(),
}));
jest.mock('@/pages-modules/gameplay/encounters/usePreBattleSkirmish', () => {
  const real = jest.requireActual(
    '@/pages-modules/gameplay/encounters/usePreBattleSkirmish',
  );
  return {
    usePreBattleSkirmish: (options: ISkirmishOptions) => {
      mockSkirmish = options;
      return real.usePreBattleSkirmish(options);
    },
  };
});
jest.mock('@/lib/encounters/playRunsInWorker', () => ({
  playBattleInWorker: async () => ({
    id: 'battle-a',
    units: [],
    // The page looks in the opening for units without a start.
    events: [{ payload: { units: [], config: { mapRadius: 8 } } }],
    config: { encounterId: 'enc-a' },
    currentState: {},
  }),
}));
jest.mock('@/engine/InteractiveSession.persistence', () => ({
  ...jest.requireActual<object>('@/engine/InteractiveSession.persistence'),
  persistInteractiveLaunchRecoveryLog: jest.fn(async () => undefined),
}));

const reference = (forceId: string) => ({
  forceId,
  forceName: forceId,
  totalBV: 1000,
  unitCount: 1,
});
const encounterOf = (id: string) => ({
  id,
  name: id,
  template: ScenarioTemplateType.Duel,
  status: EncounterStatus.Ready,
  playerForce: reference('player'),
  opponentForce: hasOpponent ? reference('opponent') : undefined,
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
const answer = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
const prepared = { prepared: {}, engineConfig: {} } as never;
const prepare = jest.mocked(prepareEncounterBattle);

const originalFetch = global.fetch;
const originalScroll = Element.prototype.scrollIntoView;
const scrolledTo = jest.fn();
/** The forces the server lists; null when it cannot. */
let forceIds: readonly string[] | null;
let hasOpponent: boolean;
let storeSession: () => Promise<unknown>;

beforeEach(() => {
  mockShown = 'enc-a';
  mockPush.mockClear();
  mockToast.mockClear();
  scrolledTo.mockClear();
  forceIds = ['player', 'opponent'];
  hasOpponent = true;
  storeSession = async () => answer({ success: true });
  prepare.mockReset().mockResolvedValue(prepared);
  Element.prototype.scrollIntoView = scrolledTo;
  global.fetch = jest.fn(async (url: unknown) => {
    if (String(url).endsWith('/session')) return storeSession();
    if (String(url) === '/api/encounters')
      return answer({ encounters: ['enc-a', 'enc-b'].map(encounterOf) });
    if (String(url) === '/api/forces' && !forceIds) return answer({}, 500);
    const forces = forceIds?.map((id) => ({ id, name: id, assignments: [] }));
    return answer({ forces, pilots: [], units: [] });
  }) as never;
});
afterEach(() => {
  global.fetch = originalFetch;
  Element.prototype.scrollIntoView = originalScroll;
  useGameplayStore.getState().reset();
  useForceStore.setState({ forces: [], error: null });
});

const auto = () => screen.getByTestId('auto-resolve-btn');
const manual = () => screen.getByTestId('play-manually-btn');
const battleStart = () => screen.getByTestId('battle-start');
const skirmishPart = () => screen.getByTestId('skirmish-launcher-section');
const tryAgain = () => screen.queryByRole('button', { name: 'Try Again' });
const launchError = () => screen.queryByTestId('pre-battle-launch-error');
const press = (button: HTMLElement) =>
  act(async () => {
    fireEvent.click(button);
  });

/** Opens encounter A; the result shows another encounter on the same page. */
async function openPage() {
  const page = render(<PreBattlePage />);
  await screen.findByTestId('pre-battle-page');
  return (id: string) => {
    mockShown = id;
    page.rerender(<PreBattlePage />);
  };
}

/** Whether `first` comes before `second` on the page. */
const isBefore = (first: HTMLElement, second: HTMLElement) =>
  Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );

it('takes every start away once the server says the encounter is gone', async () => {
  const turnTo = await openPage();
  storeSession = async () =>
    answer(
      { success: false, error: 'Encounter not found', errorCode: 'NOT_FOUND' },
      400,
    );
  expect(scrolledTo).not.toHaveBeenCalled();
  await press(auto());
  const page = screen.getByTestId('pre-battle-not-found');
  // The start was far down; the short page is read from its title on.
  expect(scrolledTo.mock.calls).toEqual([[{ block: 'start' }]]);
  const [top] = scrolledTo.mock.contexts as HTMLElement[];
  expect(top).toBeInTheDocument();
  expect(top).toContainElement(page);
  expect(page).toHaveTextContent('This encounter no longer exists.');
  expect(
    within(page).getByRole('link', { name: 'Back to Encounters' }),
  ).toHaveAttribute('href', '/gameplay/encounters');
  expect(within(page).getAllByRole('link')).toHaveLength(1);
  expect(screen.queryByTestId('auto-resolve-btn')).not.toBeInTheDocument();
  expect(screen.queryByTestId('launch-skirmish-btn')).not.toBeInTheDocument();

  // Drawing it again does not pull a reader back to the top.
  turnTo('enc-a');
  expect(scrolledTo).toHaveBeenCalledTimes(1);

  // Only this one is gone.
  turnTo('enc-b');
  expect(auto()).toBeEnabled();
  expect(scrolledTo).toHaveBeenCalledTimes(1);
});

it('keeps the words of any other refusal, and the other ways to start', async () => {
  await openPage();
  storeSession = async () =>
    answer(
      { success: false, error: 'Encounter is completed', errorCode: 'X' },
      400,
    );
  await press(auto());
  expect(launchError()).toHaveTextContent(/^Encounter is completed$/);
  expect(battleStart()).toContainElement(launchError());
  expect(tryAgain()).not.toBeInTheDocument();
  expect(auto()).toBeEnabled();
});

it('names the start that got no answer and tries that one again', async () => {
  await openPage();
  prepare.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await press(auto());
  expect(launchError()).toHaveTextContent('Auto-Resolve Battle did not start');
  expect(launchError()).toHaveTextContent('MekStation did not answer.');
  expect(within(launchError()!).getAllByRole('button')).toEqual([tryAgain()]);

  await press(tryAgain()!);
  expect(launchError()).not.toBeInTheDocument();
  // The pressed button is gone; the keyboard goes on from here.
  expect(battleStart()).toHaveFocus();
  // The page also builds the battle only to say how it opens.
  const started = prepare.mock.calls.filter(([{ onlyLooks }]) => !onlyLooks);
  expect(started.map(([{ fights }]) => fights)).toEqual([false, false]);
  expect(mockPush.mock.calls).toEqual([['/gameplay/games/battle-a']]);
});

it('says beside the skirmish that the skirmish did not start', async () => {
  await openPage();
  act(() =>
    mockSkirmish.showToast({
      message: 'MekStation did not answer.',
      variant: 'error',
      unanswered: true,
    }),
  );
  expect(skirmishPart()).toContainElement(launchError());
  expect(launchError()).toHaveTextContent('The skirmish did not start');
  expect(scrolledTo).toHaveBeenCalledTimes(1);
  // Its own button starts it again.
  expect(tryAgain()).not.toBeInTheDocument();
  expect(screen.getAllByRole('alert')).toHaveLength(1);
});

it('loads the forces again where it says that they are missing', async () => {
  forceIds = null;
  await openPage();
  expect(auto()).toBeDisabled();
  forceIds = ['player', 'opponent'];
  await press(tryAgain()!);
  expect(auto()).toBeEnabled();
  expect(tryAgain()).not.toBeInTheDocument();
});

it('leads to the choice of forces when one is not in the list', async () => {
  forceIds = ['player'];
  await openPage();
  expect(tryAgain()).not.toBeInTheDocument();
  expect(
    within(battleStart()).getByRole('link', { name: 'Choose Forces' }),
  ).toHaveAttribute('href', '/gameplay/encounters/enc-a');
});

it('says first which force is missing, and nothing that contradicts it', async () => {
  hasOpponent = false;
  await openPage();
  const missing = screen.getByTestId('pre-battle-forces-missing');
  expect(missing).toHaveTextContent('has no opponent force yet');
  for (const later of ['scenario-template-card', 'map-config-editor'])
    expect(isBefore(missing, screen.getByTestId(later))).toBe(true);
  expect(
    screen.queryByRole('button', { name: 'Choose Battle Mode' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/force is empty/)).not.toBeInTheDocument();
  expect(screen.getByTestId('launch-skirmish-btn')).toHaveAccessibleDescription(
    'Pick at least one player unit for the skirmish.',
  );
});

it('leads from the title to the start, past the settings', async () => {
  await openPage();
  const jump = screen.getByRole('button', { name: 'Choose Battle Mode' });
  await press(jump);
  expect(battleStart()).toHaveFocus();
  expect(scrolledTo).toHaveBeenCalledTimes(1);
  expect(battleStart()).toContainElement(auto());
});

it('puts the forces first and the skirmish after the battle itself', async () => {
  await openPage();
  const parts = [
    'forces-comparison',
    'scenario-template-card',
    'map-config-editor',
    'battle-start',
    'skirmish-launcher-section',
  ].map((id) => screen.getByTestId(id));
  for (const [index, part] of parts.slice(1).entries())
    expect(isBefore(parts[index], part)).toBe(true);
  // The usual way comes first.
  expect(isBefore(manual(), auto())).toBe(true);
  expect(manual()).toHaveTextContent('Usual Choice');
});

it('says once how arrivals work and how the forces compare', async () => {
  await openPage();
  expect(screen.getAllByText(/A unit set to turn 1/)).toHaveLength(1);
  expect(
    screen.getByText('The opponent has 100% of your Battle Value.'),
  ).toBeVisible();
});
