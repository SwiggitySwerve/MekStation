/**
 * Changing Hidden Information on the pre-battle page of a contract's battle on a
 * generated map, which offers no map picker: the sides then start on other rows,
 * so the map is made for those.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { galateaSite } from '@/lib/campaign/encounter/__tests__/contractSite.test-helpers';
import {
  generatedBoard,
  type IGeneratedBoard,
} from '@/lib/campaign/encounter/generatedBoard';
import PreBattlePage from '@/pages/gameplay/encounters/[id]/pre-battle';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
  type IForceReference,
  type IUpdateEncounterInput,
} from '@/types/encounter';
import {
  GENERATOR_VERSION,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';

const mockShowToast = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: 'enc-1' },
    asPath: '/gameplay/encounters/enc-1/pre-battle',
    push: jest.fn(),
    isReady: true,
  }),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));
jest.mock('@/pages-modules/gameplay/encounters/useIsContractBattle', () => ({
  useIsContractBattle: () => true,
}));
jest.mock('@/utils/gameplay/battlefield/generate', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/battlefield/generate')
  >('@/utils/gameplay/battlefield/generate');
  return {
    ...actual,
    generateBattlefield: jest.fn(actual.generateBattlefield),
  };
});
const generate = jest.mocked(generateBattlefield);
const { generateBattlefield: realGenerate } = jest.requireActual<
  typeof import('@/utils/gameplay/battlefield/generate')
>('@/utils/gameplay/battlefield/generate');

const force = (forceId: string): IForceReference => ({
  forceId,
  forceName: forceId,
  totalBV: 1000,
  unitCount: 1,
});

const realFetch = global.fetch;
let usual: IGeneratedBoard;
let hidden: IGeneratedBoard;
let stored: IEncounter;
/** Lets the oldest waiting save through. */
let waiting: (() => void)[];

const answer = (body: unknown) =>
  // A server's answer is never the object that was sent.
  ({
    ok: true,
    status: 200,
    json: async () => JSON.parse(JSON.stringify(body)),
  }) as Response;

beforeAll(async () => {
  const { profile, seed } = await galateaSite();
  const asked = { site: profile, seed, radius: 8 } as const;
  usual = generatedBoard(asked)!;
  hidden = generatedBoard({ ...asked, hidden: true })!;
});

beforeEach(() => {
  mockShowToast.mockClear();
  generate.mockReset().mockImplementation(realGenerate);
  waiting = [];
  stored = {
    id: 'enc-1',
    name: 'Night Raid',
    status: EncounterStatus.Ready,
    playerForce: force('Lance A'),
    opponentForce: force('Lance B'),
    mapConfig: {
      radius: 8,
      terrain: TerrainPreset.Rough,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
      ...usual,
    },
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    optionalRules: [],
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  };
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const patch = JSON.parse(String(init.body)) as IUpdateEncounterInput;
      await new Promise<void>((resolve) => waiting.push(resolve));
      stored = { ...stored, ...patch } as IEncounter;
      return answer({ success: true });
    }
    return String(url) === '/api/encounters'
      ? answer({ encounters: [stored] })
      : answer({
          forces: ['Lance A', 'Lance B'].map((id) => ({
            id,
            name: id,
            assignments: [],
          })),
          pilots: [],
          units: [],
        });
  }) as typeof fetch;
});
afterEach(() => {
  global.fetch = realFetch;
});

const saveNext = () =>
  act(async () => {
    await waitFor(() => expect(waiting).not.toHaveLength(0));
    waiting.shift()!();
  });
const pick = (field: HTMLElement, value: string) =>
  act(async () => {
    fireEvent.change(field, { target: { value } });
  });

it('makes the map for the rows the sides start on, there and back', async () => {
  render(<PreBattlePage />);
  const choice = await screen.findByLabelText('Hidden Information');
  await pick(choice, 'identified');
  // A battle started now would have the old rows.
  expect(screen.getByTestId('play-manually-btn')).toBeDisabled();
  await saveNext();
  expect(hidden.origin).not.toEqual(usual.origin);
  expect(stored.mapConfig).toMatchObject({
    hiddenInformation: 'identified',
    ...hidden,
  });

  // Another way of hiding has the same rows.
  const before = generate.mock.calls.length;
  await pick(choice, 'exact');
  await saveNext();
  expect(generate).toHaveBeenCalledTimes(before);

  await pick(choice, '');
  await saveNext();
  expect(stored.mapConfig).toMatchObject({ hiddenInformation: null, ...usual });
  expect(mockShowToast).not.toHaveBeenCalled();
});

it('keeps the new map through an edit made while it was stored', async () => {
  render(<PreBattlePage />);
  await pick(await screen.findByLabelText('Hidden Information'), 'exact');
  const mines = screen.getByTestId<HTMLSelectElement>('minefields-select');
  const field = mines.options[1]!.value;
  await pick(mines, field);
  await saveNext();
  await saveNext();
  expect(stored.mapConfig.minefields).toBeTruthy();
  expect(stored.mapConfig).toMatchObject({
    hiddenInformation: 'exact',
    ...hidden,
  });
});

it('keeps the old map and says so when there is none for the new rows', async () => {
  render(<PreBattlePage />);
  generate.mockImplementation((recipe) => ({
    ok: false,
    recipe: { ...recipe, generatorVersion: GENERATOR_VERSION },
    faults: [],
  }));
  await pick(await screen.findByLabelText('Hidden Information'), 'exact');
  await saveNext();
  expect(stored.mapConfig).toMatchObject({
    hiddenInformation: 'exact',
    ...usual,
  });
  expect(mockShowToast).toHaveBeenCalledWith({
    message:
      'No map of this site could be made for those start rows, so the map stays as it was.',
    variant: 'warning',
    duration: 0,
  });
});

it('keeps the choice and the old map when the generator breaks', async () => {
  render(<PreBattlePage />);
  generate.mockImplementation(() => {
    throw new Error('could not be loaded');
  });
  await pick(await screen.findByLabelText('Hidden Information'), 'exact');
  await saveNext();
  expect(stored.mapConfig).toMatchObject({
    hiddenInformation: 'exact',
    ...usual,
  });
  expect(mockShowToast).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining('the map stays as it was'),
    }),
  );
});

/** The page was closed while the map was made anew: the choice has the old map. */
const closedTooEarly = () => {
  stored = {
    ...stored,
    mapConfig: { ...stored.mapConfig, hiddenInformation: 'exact' },
  };
};

it('makes the map anew on the next visit after the page was closed too early', async () => {
  closedTooEarly();
  render(<PreBattlePage />);
  // Until the map is known to fit, no battle starts on it.
  expect(await screen.findByTestId('play-manually-btn')).toBeDisabled();
  await saveNext();
  expect(stored.mapConfig).toMatchObject({
    hiddenInformation: 'exact',
    ...hidden,
  });
  await waitFor(() =>
    expect(screen.getByTestId('play-manually-btn')).toBeEnabled(),
  );
});

it('does so too when the town does not fit on the new map', async () => {
  closedTooEarly();
  generate.mockImplementation((...asked) => {
    const made = realGenerate(...asked);
    return made.ok
      ? {
          ...made,
          battlefield: { ...made.battlefield, settlementDropped: true },
        }
      : made;
  });
  render(<PreBattlePage />);
  expect(await screen.findByTestId('play-manually-btn')).toBeDisabled();
  await saveNext();
  const { board, origin } = hidden;
  expect(stored.mapConfig).toMatchObject({ board, origin });
});

it('leaves a map that fits, and one of another generator version, as stored', async () => {
  const visit = render(<PreBattlePage />);
  await waitFor(() =>
    expect(screen.getByTestId('play-manually-btn')).toBeEnabled(),
  );
  visit.unmount();

  closedTooEarly();
  const { board, origin } = usual;
  const old = {
    ...origin,
    recipe: { ...origin.recipe, generatorVersion: GENERATOR_VERSION + 1 },
  };
  stored = {
    ...stored,
    mapConfig: { ...stored.mapConfig, board, origin: old },
  };
  render(<PreBattlePage />);
  await waitFor(() =>
    expect(screen.getByTestId('play-manually-btn')).toBeEnabled(),
  );
  expect(waiting).toHaveLength(0);
  expect(stored.mapConfig.origin).toEqual(old);
});
