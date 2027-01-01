/** What one side's card tells, and what a long roster folds. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IQuickGameUnit } from '@/types/quickgame';

import { atlasQuickGameUnit } from '@/stores/__tests__/quickGameUnit.test-helpers';

import { ForceDisplay } from '../QuickGameForceDisplay';

const unit = (change: Partial<IQuickGameUnit> = {}): IQuickGameUnit => ({
  ...atlasQuickGameUnit(),
  ...change,
});
const roster = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    unit({ instanceId: `u${i}`, name: `Unit ${i + 1}` }),
  );

function show(
  units: readonly IQuickGameUnit[],
  reinforcements: readonly IQuickGameUnit[] = [],
) {
  render(
    <ForceDisplay
      title="Opposition"
      force={{ name: 'x', units, totalBV: 3794, totalTonnage: 200 }}
      isOpponent
      pilotTier="Regular"
      reinforcements={reinforcements}
    />,
  );
}

const seen = () =>
  screen
    .getAllByText(/^Unit \d+$/)
    .filter((name) => name.closest('details:not([open])') === null).length;

it('shows five units and folds a longer roster after four', () => {
  show(roster(5));
  expect(seen()).toBe(5);
  expect(screen.queryByText(/More Unit/)).toBeNull();
});

it('opens the rest of a long roster on request', () => {
  show(roster(12));
  expect(screen.getAllByText(/^Unit \d+$/)).toHaveLength(12);
  expect(seen()).toBe(4);
  expect(screen.getByText('Unit 5')).not.toBeVisible();
  fireEvent.click(screen.getByText('8 More Units'));
  expect(screen.getByText('Unit 12')).toBeVisible();
  // The whole force counts, not only what is shown.
  expect(screen.getByRole('region')).toHaveTextContent('3,794 BV / 200 tons');
});

it('tells the skills in the heading, and on the rows only when units differ', () => {
  show([
    unit({ instanceId: 'a', pilotName: 'Kai' }),
    unit({ instanceId: 'b' }),
  ]);
  expect(screen.getAllByText(/Gunnery 4, Piloting 5/)).toHaveLength(1);
  expect(screen.getByText('Kai')).toBeVisible();
});

it('names each pilot of a mixed force with the skills', () => {
  show([
    unit({ instanceId: 'a', pilotName: 'Kai', gunnery: 3 }),
    unit({ instanceId: 'b', pilotName: 'Rhonda' }),
  ]);
  expect(screen.getByText('Regular · Gunnery 3–4, Piloting 5')).toBeVisible();
  expect(screen.getByText('Kai · Gunnery 3, Piloting 5')).toBeVisible();
  expect(screen.getByText('Rhonda · Gunnery 4, Piloting 5')).toBeVisible();
});

it('gives a later arrival the same figures, its turn and a heading that leaves it out of the total', () => {
  show(
    [unit()],
    [
      unit({
        instanceId: 'late',
        name: 'Locust LCT-1V',
        bv: 432,
        tonnage: 20,
        gunnery: 5,
        arrivesOnTurn: 4,
      }),
    ],
  );
  const late = screen.getByTestId('reinforcement-row');
  for (const text of [
    '20t',
    '432 BV',
    'Arrives Turn 4',
    'Gunnery 5, Piloting 5',
  ])
    expect(within(late).getByText(text)).toBeVisible();
  expect(
    screen.getByRole('heading', { name: 'Not Counted Above' }).parentElement,
  ).toContainElement(late);
});
