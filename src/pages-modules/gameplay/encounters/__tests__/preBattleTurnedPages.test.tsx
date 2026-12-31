/**
 * The pre-battle page with its real launch hooks, turned from one encounter to
 * another as Next.js does: the page and its state stay, only the id changes.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';

import { prepareEncounterBattle } from '@/pages-modules/gameplay/encounters/prepareEncounterBattle';
import PreBattlePage from '@/pages/gameplay/encounters/[id]/pre-battle';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';

let mockShown: string;
let mockSkirmishLaunching: boolean;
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
    usePreBattleSkirmish: (options: unknown) => ({
      ...real.usePreBattleSkirmish(options),
      isLaunching: mockSkirmishLaunching,
    }),
  };
});
jest.mock('@/lib/encounters/playRunsInWorker', () => ({
  playBattleInWorker: async () => ({
    id: 'battle-a',
    units: [],
    events: [],
    config: { encounterId: 'enc-a' },
    currentState: {},
  }),
}));
jest.mock('@/engine/InteractiveSession.persistence', () => ({
  ...jest.requireActual<object>('@/engine/InteractiveSession.persistence'),
  persistInteractiveLaunchRecoveryLog: jest.fn(async () => undefined),
}));

const STARTING = 'A battle is starting. Another cannot start meanwhile.';
const OWN_FORCES = 'Fight this encounter with its own forces.';
const CARDS = [
  'auto-resolve-btn',
  'play-manually-btn',
  'simulate-battle-btn',
  'networked-1v1-btn',
];

const reference = (forceId: string) => ({
  forceId,
  forceName: forceId,
  totalBV: 1000,
  unitCount: 1,
});
const encounterOf = (id: string) => ({
  id,
  name: id,
  status: EncounterStatus.Ready,
  playerForce: reference('player'),
  opponentForce: reference('opponent'),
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
let storeSession: () => Promise<unknown>;

beforeEach(() => {
  mockShown = 'enc-a';
  mockSkirmishLaunching = false;
  mockPush.mockClear();
  mockToast.mockClear();
  scrolledTo.mockClear();
  forceIds = ['player', 'opponent'];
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
});

const auto = () => screen.getByTestId('auto-resolve-btn');
const skirmish = () => screen.getByTestId('launch-skirmish-btn');
const launchError = () => screen.queryByTestId('pre-battle-launch-error');
const press = (button: HTMLElement) =>
  act(async () => {
    fireEvent.click(button);
  });

/** Opens encounter A; the result shows another encounter on the same page. */
async function openPage() {
  const page = render(<PreBattlePage />);
  await screen.findByTestId('auto-resolve-btn');
  return (id: string) => {
    mockShown = id;
    page.rerender(<PreBattlePage />);
  };
}

/** Starts a battle on A that waits to be stored, and turns to B. */
async function leaveWhileStoring() {
  const turnTo = await openPage();
  const stored = Promise.withResolvers<unknown>();
  storeSession = () => stored.promise;
  await press(auto());
  turnTo('enc-b');
  storeSession = async () => answer({ success: true });
  return {
    turnTo,
    finish: () => act(async () => stored.resolve(answer({ success: true }))),
  };
}

it('leaves the launch error of an encounter behind with it', async () => {
  const turnTo = await openPage();
  prepare.mockRejectedValueOnce(new Error('Fault of A'));
  await press(auto());
  expect(launchError()).toHaveTextContent('Fault of A');
  expect(scrolledTo).toHaveBeenCalledTimes(1);

  turnTo('enc-b');
  expect(launchError()).not.toBeInTheDocument();
  // Whoever comes back starts afresh, without a jump to an old error.
  turnTo('enc-a');
  expect(launchError()).not.toBeInTheDocument();
  expect(scrolledTo).toHaveBeenCalledTimes(1);
});

it('does not show a start that was given up as the one that runs', async () => {
  const turnTo = await openPage();
  const wait = Promise.withResolvers<never>();
  prepare.mockReturnValueOnce(wait.promise);
  await press(auto());
  expect(auto()).toHaveTextContent('Resolving Battle...');
  turnTo('enc-b');
  turnTo('enc-a');
  expect(auto()).toHaveTextContent('Auto-Resolve Battle');
  // The old start has not ended, so a new one has to wait for it.
  expect(auto()).toBeDisabled();
  expect(auto()).toHaveAccessibleDescription(STARTING);

  await act(async () => wait.resolve(prepared));
  expect(auto()).toBeEnabled();
  const second = Promise.withResolvers<never>();
  prepare.mockReturnValueOnce(second.promise);
  await press(auto());
  expect(auto()).toHaveTextContent('Resolving Battle...');
  await act(async () => second.reject(new Error('Fault of A')));
  expect(launchError()).toHaveTextContent('Fault of A');
});

it('shows a skirmish as launching only where it was launched', async () => {
  const turnTo = await openPage();
  mockSkirmishLaunching = true;
  turnTo('enc-a');
  expect(skirmish()).toHaveTextContent('Launching…');
  turnTo('enc-b');
  expect(skirmish()).toHaveTextContent('Launch Skirmish');
  expect(skirmish()).toBeDisabled();
  expect(skirmish()).toHaveAccessibleDescription(STARTING);

  mockSkirmishLaunching = false;
  turnTo('enc-b');
  mockSkirmishLaunching = true;
  turnTo('enc-b');
  expect(skirmish()).toHaveTextContent('Launching…');
});

it('offers a battle that was stored after leaving again on return', async () => {
  const { turnTo, finish } = await leaveWhileStoring();
  expect(auto()).not.toHaveTextContent('Resolving Battle...');
  expect(auto()).toBeDisabled();
  await finish();
  expect(auto()).toBeEnabled();
  turnTo('enc-a');
  await press(screen.getByRole('button', { name: 'Retry Battle Launch' }));
  expect(mockPush.mock.calls).toEqual([['/gameplay/games/battle-a']]);
});

it('keeps the retry of one encounter apart from the error of another', async () => {
  const { turnTo, finish } = await leaveWhileStoring();
  await finish();
  prepare.mockRejectedValueOnce(new Error('Fault of B'));
  await press(auto());
  expect(launchError()).toHaveTextContent('Fault of B');
  turnTo('enc-a');
  expect(
    screen.getByRole('button', { name: 'Retry Battle Launch' }),
  ).toBeEnabled();
  expect(launchError()).not.toBeInTheDocument();
});

it('says in words that a page without JSON answered instead', async () => {
  await openPage();
  storeSession = async () => ({
    ok: false,
    status: 502,
    json: async () => JSON.parse('<html>502 Bad Gateway</html>'),
  });
  await press(auto());
  expect(launchError()).toHaveTextContent(
    /^The battle could not be saved\. Check that MekStation is running, then try again\.$/,
  );
});

it.each([
  [
    [],
    'The forces of this encounter are not in your list of forces, so the battle cannot start. Choose again on the encounter page.',
  ],
  [
    ['opponent'],
    'The player force of this encounter is not in your list of forces, so the battle cannot start. Choose again on the encounter page.',
  ],
  [
    ['player'],
    'The opponent force of this encounter is not in your list of forces, so the battle cannot start. Choose again on the encounter page.',
  ],
  [
    null,
    'The forces could not be loaded, so the battle cannot start. Reload the page to try again.',
  ],
])(
  'keeps every battle card off while only %j are listed, and says why',
  async (listed, reason) => {
    forceIds = listed;
    await openPage();
    for (const id of CARDS) expect(screen.getByTestId(id)).toBeDisabled();
    for (const id of CARDS.slice(0, 3))
      expect(screen.getByTestId(id)).toHaveAccessibleDescription(reason);
    expect(screen.getAllByText(reason)).toHaveLength(1);
    expect(screen.queryByText(OWN_FORCES)).not.toBeInTheDocument();
    await press(auto());
    expect(prepare).not.toHaveBeenCalled();
    expect(launchError()).not.toBeInTheDocument();
    // A skirmish brings its own units, so nothing about it changes.
    expect(skirmish()).not.toHaveAccessibleDescription(reason);
  },
);

it('offers the battle when both forces are listed', async () => {
  await openPage();
  for (const id of CARDS.slice(0, 3))
    expect(screen.getByTestId(id)).toBeEnabled();
  expect(screen.getByText(OWN_FORCES)).toBeInTheDocument();
});
