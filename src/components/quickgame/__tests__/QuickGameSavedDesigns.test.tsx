import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import type {
  IQuickGameInstance,
  IQuickGameUnitRequest,
} from '@/types/quickgame';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  listQuickGameSavedDesigns,
  loadQuickGameSavedDesign,
} from '@/services/units/quickGameSavedDesigns';
import {
  createQuickGameInstance,
  createQuickGameUnit,
  QuickGameStep,
} from '@/types/quickgame';

import { UnitSelectionStep } from '../QuickGameSetupUnitSelection';

jest.mock('@/services/units/quickGameSavedDesigns');
const mockAddUnit = jest.fn();
const mockState = {
  game: null as IQuickGameInstance | null,
  addUnit: mockAddUnit,
  removeUnit: jest.fn(),
  updateUnitSkills: jest.fn(),
  nextStep: jest.fn(),
};
jest.mock('@/stores/useQuickGameStore', () => ({
  useQuickGameSelector: (select: (state: typeof mockState) => unknown) =>
    select(mockState),
  useQuickGameStore: { getState: () => mockState },
}));

const list = jest.mocked(listQuickGameSavedDesigns);
const load = jest.mocked(loadQuickGameSavedDesign);
const saved = {
  id: 'custom-warhammer',
  name: 'Warhammer Test',
  tonnage: 70,
  unitType: 'BattleMech',
  currentVersion: 2,
};
const request = {
  sourceUnitId: saved.id,
  name: saved.name,
  tonnage: 70,
  chassis: 'Warhammer',
  variant: 'Test',
  bv: 1334,
  maxArmor: { left_arm: 20 },
  maxStructure: { left_arm: 11 },
};

beforeEach(() => {
  jest.clearAllMocks();
  list.mockReset();
  load.mockReset();
  mockState.game = createQuickGameInstance();
  list.mockResolvedValue([saved]);
  load.mockResolvedValue(request);
});

function deferredLoad() {
  let resolve!: (value: IQuickGameUnitRequest) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<IQuickGameUnitRequest>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  load.mockReturnValueOnce(promise);
  return { resolve, reject };
}

// Settles the mocked saved-design catalog inside act, so the picker has
// committed its loaded state before the test queries it. A bare render left
// the first findByRole racing a cold, coverage-instrumented first render
// against its 1s budget on a busy runner.
async function renderSelection() {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(<UnitSelectionStep />);
  });
  return view;
}

async function startSavedLoad() {
  const button = await screen.findByRole('button', {
    name: 'Add saved design Warhammer Test',
  });
  await act(async () => fireEvent.click(button));
}

it('blocks progression with an existing stock unit while a saved design loads', async () => {
  const game = mockState.game!;
  mockState.game = {
    ...game,
    playerForce: { ...game.playerForce, units: [createQuickGameUnit(request)] },
  };
  const pending = deferredLoad();
  await renderSelection();
  await startSavedLoad();
  const next = screen.getByRole('button', {
    name: 'Continue to Configuration',
  });
  expect(next).toBeDisabled();
  fireEvent.click(next);
  await startSavedLoad();
  expect(mockState.nextStep).not.toHaveBeenCalled();
  expect(load).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve(request));
  expect(mockAddUnit).toHaveBeenCalledTimes(1);
  expect(next).toBeEnabled();
});

it('discards a saved load that completes after unmount', async () => {
  const pending = deferredLoad();
  const view = await renderSelection();
  await startSavedLoad();
  view.unmount();
  await act(async () => pending.resolve(request));
  expect(mockAddUnit).not.toHaveBeenCalled();
});

it('discards completion after navigation even before the selection view unmounts', async () => {
  const pending = deferredLoad();
  await renderSelection();
  await startSavedLoad();
  mockState.game = {
    ...mockState.game!,
    step: QuickGameStep.ConfigureScenario,
  };
  await act(async () => pending.resolve(request));
  expect(mockAddUnit).not.toHaveBeenCalled();
});

it('discards completion when the active game is cleared', async () => {
  const pending = deferredLoad();
  await renderSelection();
  await startSavedLoad();
  mockState.game = null;
  await act(async () => pending.resolve(request));
  expect(mockAddUnit).not.toHaveBeenCalled();
});

it('discards a replaced game load without disturbing a new pending selection', async () => {
  const previous = deferredLoad();
  const view = await renderSelection();
  await startSavedLoad();
  mockState.game = createQuickGameInstance();
  view.rerender(<UnitSelectionStep />);
  const current = deferredLoad();
  await startSavedLoad();
  await act(async () => previous.resolve(request));
  expect(mockAddUnit).not.toHaveBeenCalled();
  expect(screen.getByText('Loading saved construction…')).toBeVisible();
  await act(async () => current.resolve(request));
  expect(mockAddUnit).toHaveBeenCalledTimes(1);
});

it('discards rejection from a replaced game and permits retry after a current failure', async () => {
  const previous = deferredLoad();
  const view = await renderSelection();
  await startSavedLoad();
  mockState.game = createQuickGameInstance();
  view.rerender(<UnitSelectionStep />);
  await act(async () => previous.reject(new Error('old game failure')));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  const current = deferredLoad();
  await startSavedLoad();
  await act(async () => current.reject(new Error('current failure')));
  expect(screen.getByRole('alert')).toHaveTextContent('current failure');
  await startSavedLoad();
  await waitFor(() => expect(mockAddUnit).toHaveBeenCalledWith(request));
});

it('adds an eligible saved construction by its exact custom reference and retains stock choices', async () => {
  await renderSelection();
  expect(screen.getByRole('button', { name: /Atlas AS7-D/ })).toBeVisible();
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Add saved design Warhammer Test',
    }),
  );
  await waitFor(() => expect(mockAddUnit).toHaveBeenCalledWith(request));
  expect(load).toHaveBeenCalledWith(saved.id);
});

it('shows pending catalog state without blocking stock choices', () => {
  list.mockReturnValue(new Promise(() => {}));
  render(<UnitSelectionStep />);
  expect(screen.getByText('Loading saved designs')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Atlas AS7-D/ }));
  expect(mockAddUnit).toHaveBeenCalledWith(
    expect.objectContaining({ sourceUnitId: 'atlas-as7-d' }),
  );
});

it('retries a failed catalog and shows no saved choices when none qualify', async () => {
  list.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
  await renderSelection();
  expect(await screen.findByText('Saved designs unavailable')).toBeVisible();
  fireEvent.click(
    screen.getByRole('button', { name: 'Try Again: Saved Designs' }),
  );
  expect(await screen.findByText('No saved designs')).toBeVisible();
  expect(
    screen.queryByRole('button', { name: /Add saved design/ }),
  ).not.toBeInTheDocument();
});

it('loads stock model choices on demand, uses the catalog id and permits local appearance selection on the roster', async () => {
  const service = getCanonicalUnitService();
  const index = jest.spyOn(service, 'getIndex').mockResolvedValue([]);
  mockState.game = {
    ...mockState.game!,
    playerForce: {
      ...mockState.game!.playerForce,
      units: [
        createQuickGameUnit({
          ...request,
          sourceUnitId: 'marauder-mad-3d',
          chassis: 'Marauder',
          name: 'Marauder MAD-3D',
          variant: 'MAD-3D',
          tonnage: 75,
        }),
      ],
    },
  };
  try {
    await renderSelection();
    // The platoon and squad starters look up their troopers.
    index.mockClear();
    const appearance = screen.getByRole('combobox', {
      name: 'Battle miniature for Marauder MAD-3D',
    });
    fireEvent.change(appearance, { target: { value: 'marauder-leaning' } });
    expect(appearance).toHaveValue('marauder-leaning');
    expect(mockAddUnit).not.toHaveBeenCalled();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Browse 3D Models' })),
    );
    expect(index).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('searchbox', { name: 'Search 3D units' }),
    ).toBeVisible();
    expect(
      screen.getByText('No units match the current filter.'),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show Starter Units' }));
    expect(screen.getByRole('button', { name: /Atlas AS7-D/ })).toBeVisible();
  } finally {
    index.mockRestore();
    localStorage.clear();
  }
});

it('surfaces a stale or invalid saved construction without adding a substitute', async () => {
  load.mockRejectedValueOnce(
    new Error('Saved construction no longer qualifies'),
  );
  await renderSelection();
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Add saved design Warhammer Test',
    }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'no longer qualifies',
  );
  expect(mockAddUnit).not.toHaveBeenCalled();
});

it('offers a saved vehicle and loads it by its vehicle reference', async () => {
  const tank = {
    ...saved,
    id: 'vehicles:custom-tank',
    name: 'Manticore Test',
    unitType: 'Vehicle',
  };
  list.mockResolvedValue([tank]);
  await renderSelection();
  await act(async () =>
    fireEvent.click(
      screen.getByRole('button', { name: 'Add saved design Manticore Test' }),
    ),
  );
  expect(load).toHaveBeenCalledWith('vehicles:custom-tank');
  expect(mockAddUnit).toHaveBeenCalledTimes(1);
});
