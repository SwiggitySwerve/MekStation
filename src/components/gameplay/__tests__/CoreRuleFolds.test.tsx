/** The Core rules in folds: how many are on, and what a search leaves. */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CORE_RULES } from '@/constants/scenario/battleSetupRules';

import { CoreRuleFolds } from '../CoreRuleFolds';

const folds = () =>
  screen
    .getAllByRole('group')
    .map((fold) => [
      fold.querySelector('summary')?.textContent,
      fold.hasAttribute('open'),
    ]);

function show(stored: readonly string[] = []) {
  render(
    <CoreRuleFolds
      stored={stored}
      renderRule={({ id, label }) => <p key={id}>{label}</p>}
    />,
  );
  return screen.getByRole('textbox', { name: 'Search Core rules' });
}

it('starts closed, with every rule once and the number that is on', () => {
  show(['core_leg_damage', 'core_water', 'core_flamers', 'quirks_off']);
  expect(folds()).toEqual([
    ['Movement and Falls · 2 On', false],
    ['Melee', false],
    ['Weapons and Damage · 1 On', false],
    ['Electronics', false],
  ]);
  for (const { label } of CORE_RULES)
    expect(screen.getByText(label)).toBeInTheDocument();
});

it('opens what a search finds, by name or text, and closes it after', () => {
  const search = show();
  fireEvent.change(search, { target: { value: 'FLAMER' } });
  expect(folds()).toEqual([['Weapons and Damage', true]]);
  expect(screen.getByText('Flamers Heat and Damage')).toBeInTheDocument();
  expect(screen.queryByText('Tougher Autocannons')).not.toBeInTheDocument();

  fireEvent.change(search, { target: { value: 'no such rule' } });
  expect(screen.queryAllByRole('group')).toEqual([]);
  expect(screen.getByRole('status')).toHaveTextContent('No Core rule');

  fireEvent.change(search, { target: { value: '' } });
  expect(folds()).toHaveLength(4);
  expect(folds().every(([, open]) => !open)).toBe(true);
});

it('does not send the form when Enter is pressed in the search', () => {
  // fireEvent answers false when the key's usual effect is prevented.
  expect(fireEvent.keyDown(show(), { key: 'Enter' })).toBe(false);
});
