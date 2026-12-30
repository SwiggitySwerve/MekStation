import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type {
  IQuickGameInstance,
  IQuickGameUnitRequest,
} from '@/types/quickgame';

import { FACTION_PAINTS } from '@/components/gameplay/miniatureAssets/paint';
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
jest.mock('../ForcePaintPreview', () => ({
  ForcePaintPreview: ({ unit }: { unit: IQuickGameUnitRequest }) => (
    <span data-testid="paint-preview">{unit.name}</span>
  ),
}));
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

afterEach(() => {
  localStorage.clear();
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

async function togglePaint() {
  const summary = screen
    .getByTestId('force-paint-options')
    .querySelector('summary')!;
  await userEvent.click(summary);
  return summary;
}

it('keeps one Continue with force totals before the roster and unit choices', async () => {
  const game = mockState.game!;
  const unit = createQuickGameUnit(request);
  mockState.game = {
    ...game,
    playerForce: {
      ...game.playerForce,
      units: [unit],
      totalBV: unit.bv,
      totalTonnage: unit.tonnage,
    },
  };
  await renderSelection();
  const next = screen.getByRole('button', { name: 'Continue' });
  const force = screen.getByRole('region', { name: 'Your Force' });
  expect(force).toContainElement(next);
  expect(force).toHaveTextContent(unit.bv.toLocaleString() + ' BV');
  expect(screen.getByText(/Battle Value \(BV\)/)).toBeVisible();
  expect(screen.queryByText(/Skill:/)).toBeNull();
  const pilot = screen.getByRole('combobox', {
    name: 'Pilot skill for ' + unit.name,
  });
  expect(pilot).toHaveDisplayValue('Regular (4/5)');
  expect(next.compareDocumentPosition(pilot)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(
    next.compareDocumentPosition(
      screen.getByRole('button', { name: /Atlas AS7-D/ }),
    ),
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  fireEvent.click(next);
  expect(mockState.nextStep).toHaveBeenCalledTimes(1);
});

it('mounts one preview only while painting and skips units without models', async () => {
  const game = mockState.game!;
  const atlas = createQuickGameUnit({
    ...request,
    sourceUnitId: 'atlas-as7-d',
    tonnage: 100,
    name: 'Atlas AS7-D',
  });
  const marauder = createQuickGameUnit({
    ...request,
    sourceUnitId: 'marauder-mad-3d',
    tonnage: 75,
    name: 'Marauder MAD-3D',
  });
  const noModel = createQuickGameUnit(request);
  mockState.game = {
    ...game,
    playerForce: { ...game.playerForce, units: [noModel, atlas, marauder] },
  };
  const view = await renderSelection();
  expect(screen.queryByTestId('paint-preview')).toBeNull();
  expect(screen.queryByText(/thumbnails use default colors/i)).toBeNull();
  expect(view.container.querySelector('img[src*=".webp"]')).toBeNull();
  const options = screen.getByTestId('force-paint-options');
  expect(options).not.toHaveAttribute('open');
  expect(await togglePaint()).toHaveTextContent('Force Paint');
  expect(options).toHaveAttribute('open');
  expect(options.querySelector('label')).toHaveClass('sr-only');
  const preview = screen.getByTestId('paint-preview');
  expect(preview).toHaveTextContent(atlas.name);
  expect(preview.parentElement).toHaveClass('items-start');
  expect(view.container.querySelector('img[src*=".webp"]')).toBeNull();
  mockState.game = {
    ...game,
    playerForce: { ...game.playerForce, units: [noModel, marauder] },
  };
  view.rerender(<UnitSelectionStep />);
  expect(screen.getByTestId('paint-preview')).toHaveTextContent(marauder.name);
  await togglePaint();
  expect(options).not.toHaveAttribute('open');
  expect(screen.queryByTestId('paint-preview')).toBeNull();
});

it('starts Custom from the selected faction and returns keyboard focus on reset', async () => {
  const user = userEvent.setup();
  await renderSelection();
  const summary = await togglePaint();
  const paint = screen.getByRole('combobox', { name: 'Force Paint' });
  expect(paint).toHaveAccessibleDescription(/this browser only/);
  const [preset] = FACTION_PAINTS;
  await user.selectOptions(paint, preset.name);
  expect(
    screen.getByRole('img', { name: 'Armor ' + preset.armor }),
  ).toHaveStyle({ backgroundColor: preset.armor });
  expect(screen.getByRole('img', { name: 'Trim ' + preset.trim })).toHaveStyle({
    backgroundColor: preset.trim,
  });
  await togglePaint();
  expect(summary).toHaveTextContent(preset.name);
  await togglePaint();
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Force Paint' }),
    'Custom',
  );
  const reset = screen.getByRole('button', { name: 'Use Team Colors' });
  await user.tab();
  expect(reset).toHaveFocus();
  for (const [label, color] of [
    ['Armor', preset.armor],
    ['Trim', preset.trim],
  ]) {
    await user.tab();
    const input = screen.getByLabelText(label);
    expect(input).toHaveFocus();
    expect(input).toHaveValue(color);
    expect(screen.getByText(color)).toBeVisible();
  }
  reset.focus();
  await user.keyboard('{Enter}');
  const resetPaint = screen.getByRole('combobox', { name: 'Force Paint' });
  expect(resetPaint).toHaveFocus();
  expect(resetPaint).toHaveDisplayValue('Team Colors');
  expect(screen.queryByLabelText('Armor')).toBeNull();
});

it('shares one local paint preference across the roster without changing the game or printed model', async () => {
  const game = mockState.game!;
  const stock = createQuickGameUnit({
    ...request,
    sourceUnitId: 'marauder-mad-3d',
    name: 'Marauder MAD-3D',
    chassis: 'Marauder',
    tonnage: 75,
  });
  mockState.game = {
    ...game,
    playerForce: {
      ...game.playerForce,
      units: [stock, createQuickGameUnit(request)],
      totalBV: stock.bv + request.bv,
    },
  };
  const before = JSON.stringify(mockState.game);
  const view = await renderSelection();
  await togglePaint();
  const paint = () => screen.getByRole('combobox', { name: 'Force Paint' });
  const appearance = () =>
    screen.getByRole('combobox', {
      name: 'Battle Miniature For Marauder MAD-3D',
    });
  const print = (appearance() as HTMLSelectElement).options[1].value;
  fireEvent.change(appearance(), { target: { value: print } });
  expect(appearance()).toHaveValue(print);
  expect(appearance()).toHaveAccessibleDescription(/equipment/i);
  const editor = screen.getByTestId('force-paint-options');
  expect(paint()).toHaveDisplayValue('Team Colors');
  const [preset] = FACTION_PAINTS;
  fireEvent.change(paint(), { target: { value: preset.code } });
  expect(
    screen.getByRole('img', { name: 'Armor ' + preset.armor }),
  ).toHaveStyle({
    backgroundColor: preset.armor,
  });
  expect(screen.queryByRole('group', { name: /Force paint for/ })).toBeNull();
  fireEvent.change(paint(), { target: { value: 'custom' } });
  fireEvent.change(screen.getByLabelText('Armor'), {
    target: { value: '#123456' },
  });
  fireEvent.change(screen.getByLabelText('Trim'), {
    target: { value: '#abcdef' },
  });
  expect(appearance()).toHaveValue(print);
  expect(view.container.querySelector('img[src*=".webp"]')).toBeNull();
  expect(screen.queryByText(/thumbnails use default colors/i)).toBeNull();
  expect(within(editor).getByTestId('paint-preview')).toHaveTextContent(
    stock.name,
  );
  expect(screen.queryByRole('group', { name: /Force paint for/ })).toBeNull();
  view.unmount();
  await renderSelection();
  const swatch = within(screen.getByTestId('force-paint-options'));
  expect(swatch.getByRole('img', { name: 'Armor #123456' })).toHaveStyle({
    backgroundColor: '#123456',
  });
  expect(swatch.getByRole('img', { name: 'Trim #abcdef' })).toHaveStyle({
    backgroundColor: '#abcdef',
  });

  expect(screen.getByTestId('force-paint-options')).toHaveTextContent('Custom');
  await togglePaint();
  expect(paint()).toHaveDisplayValue('Custom');
  expect(screen.getByLabelText('Armor')).toHaveValue('#123456');
  expect(screen.getByLabelText('Trim')).toHaveValue('#abcdef');
  expect(appearance()).toHaveValue(print);
  expect(mockAddUnit).not.toHaveBeenCalled();
  expect(mockState.updateUnitSkills).not.toHaveBeenCalled();
  expect(mockState.removeUnit).not.toHaveBeenCalled();
  expect(mockState.nextStep).not.toHaveBeenCalled();
  expect(JSON.stringify(mockState.game)).toEqual(before);
  fireEvent.click(screen.getByRole('button', { name: 'Use Team Colors' }));
  expect(paint()).toHaveDisplayValue('Team Colors');
  expect(appearance()).toHaveValue(print);
});

it('explains how to continue from an empty force even after choosing paint', async () => {
  await renderSelection();
  const next = screen.getByRole('button', {
    name: 'Continue',
  });
  expect(next).toBeDisabled();
  expect(screen.queryByText(/default colors/i)).toBeNull();
  expect(
    screen.getByTestId('force-paint-options').querySelector('summary'),
  ).toHaveTextContent('Force Paint');
  expect(next).toHaveAccessibleDescription('Add a unit to continue.');
  expect(screen.queryByRole('combobox', { name: 'Force Paint' })).toBeNull();
  expect(screen.getByTestId('force-paint-options')).toHaveTextContent(
    'Team Colors',
  );
  await togglePaint();
  fireEvent.change(screen.getByRole('combobox', { name: 'Force Paint' }), {
    target: { value: 'custom' },
  });
  expect(next).toHaveAccessibleDescription('Add a unit to continue.');
  fireEvent.click(screen.getByRole('button', { name: 'Use Team Colors' }));
});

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
    name: 'Continue',
  });
  expect(next).toBeDisabled();
  expect(next).toHaveAccessibleDescription(
    'Wait for the unit to finish loading.',
  );
  fireEvent.click(next);
  await startSavedLoad();
  expect(mockState.nextStep).not.toHaveBeenCalled();
  expect(load).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve(request));
  expect(mockAddUnit).toHaveBeenCalledTimes(1);
  expect(next).toBeEnabled();
  expect(next).not.toHaveAttribute('aria-describedby');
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
      name: 'Battle Miniature For Marauder MAD-3D',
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
    expect(
      screen.getByRole('heading', { level: 4, name: 'BattleMechs' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: /Atlas AS7-D/ })).toBeVisible();
  } finally {
    index.mockRestore();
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
