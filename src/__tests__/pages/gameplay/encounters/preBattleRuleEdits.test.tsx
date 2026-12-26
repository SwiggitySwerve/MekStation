/** Editing rules and the map on the pre-battle page while saves are slow. */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import PreBattlePage from '@/pages/gameplay/encounters/[id]/pre-battle';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
  type IForceReference,
  type IUpdateEncounterInput,
} from '@/types/encounter';
import { ForceStatus, ForceType, type IForce } from '@/types/force';
import { HIDDEN_INFORMATION_SOLO_HELP } from '@/utils/gameplay/hiddenInformation';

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

const force = (forceId: string): IForceReference => ({
  forceId,
  forceName: forceId,
  totalBV: 1000,
  unitCount: 1,
});

const realFetch = global.fetch;
let stored: IEncounter;
let storedForces: IForce[];
/** Lets the oldest waiting save through. */
let waiting: (() => void)[];

const answer = (body: unknown) =>
  ({ ok: true, status: 200, json: async () => body }) as Response;

beforeEach(() => {
  waiting = [];
  storedForces = [];
  stored = {
    id: 'enc-1',
    name: 'Night Raid',
    status: EncounterStatus.Ready,
    playerForce: force('Lance A'),
    opponentForce: force('Lance B'),
    mapConfig: {
      radius: 6,
      terrain: TerrainPreset.Clear,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    optionalRules: [],
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  };
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      await new Promise<void>((resolve) => waiting.push(resolve));
      const patch = JSON.parse(String(init.body)) as IUpdateEncounterInput;
      stored = { ...stored, ...patch } as IEncounter;
      return answer({ success: true });
    }
    return String(url) === '/api/encounters'
      ? answer({ encounters: [stored] })
      : answer({ forces: storedForces, pilots: [], units: [] });
  }) as typeof fetch;
});
afterEach(() => {
  global.fetch = realFetch;
});

const saveNext = () => act(async () => waiting.shift()?.());

it('keeps quick typing and map choices while the saves run', async () => {
  render(<PreBattlePage />);
  const limit = await screen.findByTestId('turn-limit-input');

  await act(async () => {
    fireEvent.change(limit, { target: { value: '1' } });
  });
  expect(limit).toBeInTheDocument();
  await act(async () => {
    fireEvent.change(limit, { target: { value: '15' } });
  });
  await act(async () => {
    fireEvent.change(screen.getByTestId('map-radius-select'), {
      target: { value: '12' },
    });
  });
  await act(async () => {
    fireEvent.change(screen.getByTestId('terrain-preset-select'), {
      target: { value: TerrainPreset.Rough },
    });
  });

  // A battle started now would still use the stored rules.
  expect(screen.getByTestId('play-manually-btn')).toBeDisabled();
  expect(limit).toHaveValue(15);

  for (let save = 0; save < 4; save += 1) await saveNext();

  expect(limit).toBeInTheDocument();
  expect(limit).toHaveValue(15);
  expect(stored.victoryConditions).toEqual([
    { type: VictoryConditionType.DestroyAll },
    { type: VictoryConditionType.TurnLimit, turnLimit: 15 },
  ]);
  expect(stored.mapConfig).toMatchObject({
    radius: 12,
    terrain: TerrainPreset.Rough,
  });
  expect(screen.getByTestId('play-manually-btn')).toBeEnabled();
});

it('keeps the chosen hidden information for the next visit, and takes it away', async () => {
  const visit = render(<PreBattlePage />);
  const choice = await screen.findByLabelText('Hidden Information');
  expect(choice).toHaveValue('');
  expect(choice).toHaveDisplayValue('Off: Everyone Sees Everything');
  expect(screen.queryByText(HIDDEN_INFORMATION_SOLO_HELP)).toBeNull();

  await act(async () => {
    fireEvent.change(choice, { target: { value: 'identified' } });
  });
  expect(screen.getByText(HIDDEN_INFORMATION_SOLO_HELP)).toBeInTheDocument();
  await saveNext();
  expect(stored.mapConfig.hiddenInformation).toBe('identified');

  visit.unmount();
  render(<PreBattlePage />);
  const again = await screen.findByLabelText('Hidden Information');
  await waitFor(() => expect(again).toHaveValue('identified'));
  await act(async () => {
    fireEvent.change(again, { target: { value: '' } });
  });
  await saveNext();
  // `null` takes the stored setting away; an absent key would keep it.
  expect(stored.mapConfig.hiddenInformation).toBeNull();
});

it('does not offer hidden information for a battle that Solo operations fight', async () => {
  stored = { ...stored, soloOperation: true };
  render(<PreBattlePage />);
  expect(await screen.findByLabelText('Minefields')).toBeInTheDocument();
  expect(screen.queryByLabelText('Hidden Information')).toBeNull();
});

it('keeps one battle worker ready through the edits and closes it with the page', async () => {
  storedForces = ['Lance A', 'Lance B'].map((id) => ({
    id,
    name: id,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments: [],
    stats: {
      totalBV: 0,
      totalTonnage: 0,
      assignedPilots: 0,
      assignedUnits: 0,
      emptySlots: 0,
      averageSkill: null,
    },
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  }));
  const started = jest.fn();
  const terminate = jest.fn();
  Object.defineProperty(globalThis, 'Worker', {
    configurable: true,
    value: class {
      terminate = terminate;
      constructor() {
        started();
      }
    },
  });
  try {
    const page = render(<PreBattlePage />);
    const limit = await screen.findByTestId('turn-limit-input');
    await screen.findByTestId('auto-resolve-btn');
    expect(started).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.change(limit, { target: { value: '15' } });
    });
    await saveNext();
    await screen.findByTestId('auto-resolve-btn');
    expect(started).toHaveBeenCalledTimes(1);
    expect(terminate).not.toHaveBeenCalled();

    page.unmount();
    expect(terminate).toHaveBeenCalledTimes(1);
  } finally {
    Reflect.deleteProperty(globalThis, 'Worker');
  }
});
