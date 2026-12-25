import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { toSelection } from '@/components/gameplay/UnitPicker.catalog';
import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import {
  getCanonicalUnitService,
  resetCanonicalUnitService,
} from '@/services/units/CanonicalUnitService';
import { listQuickGameSavedDesigns } from '@/services/units/quickGameSavedDesigns';
import { useQuickGameStore } from '@/stores/useQuickGameStore';
import { GameSide } from '@/types/gameplay';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import {
  loadQuickGameStockDesign,
  SMALL_STARTER_SECTIONS,
} from '../quickGameSetup.helpers';
import { UnitSelectionStep } from '../QuickGameSetupUnitSelection';

jest.mock('@/services/units/quickGameSavedDesigns');

const starters = SMALL_STARTER_SECTIONS.flatMap((section) => section.units);

beforeEach(() => {
  resetCanonicalUnitService();
  useQuickGameStore.getState().startNewGame();
  jest.mocked(listQuickGameSavedDesigns).mockResolvedValue([]);
  // Serves the committed catalog files to the real unit service.
  jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost');
    const file = path.join(
      process.cwd(),
      'public',
      decodeURIComponent(url.pathname),
    );
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return { ok: true, status: 200, json: async () => data } as Response;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

it.each(starters)(
  '$reference loads armed, with its family and the tons it lists',
  async ({ line, reference }) => {
    const unit = await loadQuickGameStockDesign(reference);
    expect(unit.sourceUnitId).toBe(reference);
    expect(unit.tonnage).toBe(Number.parseInt(line ?? '0', 10));
    expect(unit.bv).toBe(
      calculateUnitBV(await getCanonicalUnitService().getById(reference)),
    );
    const adapted = await adaptUnit(unit.sourceUnitId, {
      side: GameSide.Player,
    });
    expect(adapted?.weapons.length).toBeGreaterThan(0);
  },
);

it('adds a platoon and a squad on click, with no miniature and no tons', async () => {
  await act(async () => {
    render(<UnitSelectionStep />);
  });
  expect(screen.getByText('Infantry Platoons')).toBeInTheDocument();
  expect(screen.getByText('Battle Armor')).toBeInTheDocument();
  for (const name of [/Foot Platoon \(Rifle\)/, /Elemental Battle Armor/]) {
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name })),
    );
    await waitFor(() =>
      expect(screen.queryByText('Loading stock design…')).toBeNull(),
    );
  }
  // Once on the starter button and once on the Your Force row.
  await waitFor(() =>
    expect(screen.getAllByText('28 Troopers · Foot')).toHaveLength(2),
  );
  expect(screen.queryByLabelText(/Battle miniature for/)).toBeNull();
  const force = useQuickGameStore.getState().game!.playerForce;
  expect(force.units).toHaveLength(2);
  expect(force.totalTonnage).toBe(0);
});

it('names a platoon or squad without its family', () => {
  for (const family of ['infantry', 'battlearmor'] as const) {
    const { designation } = toSelection({
      id: 'x',
      chassis: 'Foot Platoon',
      variant: '(Rifle)',
      family,
      tonnage: 0,
    } as Parameters<typeof toSelection>[0]);
    expect(designation).toBe('Foot Platoon (Rifle)');
  }
});
