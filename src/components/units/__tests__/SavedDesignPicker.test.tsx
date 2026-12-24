import { render, screen } from '@testing-library/react';

import { SavedDesignPicker } from '../SavedDesignPicker';

const design = (id: string) => ({
  id,
  name: id,
  tonnage: 70,
  unitType: 'BattleMech',
  currentVersion: 1,
});

/** The status line the picker shows for one saved-design index. */
async function statusFor(rows: readonly unknown[]): Promise<string | null> {
  const loadSavedDesignIndex = () => Promise.resolve(rows);
  render(
    <SavedDesignPicker
      loadSavedDesignIndex={loadSavedDesignIndex}
      onAdd={() => {}}
    />,
  );
  await screen.findByText(/saved design.* (ready|unavailable)/);
  return screen.getByRole('status').textContent;
}

it.each([
  [[design('a')], '1 saved design ready'],
  [[design('a'), design('b')], '2 saved designs ready'],
  [[design('a'), { id: 'broken' }], '1 saved design unavailable'],
  [
    [design('a'), { id: 'broken' }, { id: 'torn' }],
    '2 saved designs unavailable',
  ],
])('counts saved designs in the right number: %#', async (rows, expected) => {
  expect(await statusFor(rows)).toBe(expected);
});
