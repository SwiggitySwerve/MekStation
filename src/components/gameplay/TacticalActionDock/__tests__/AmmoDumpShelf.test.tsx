import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import type { ITacticalCommand } from '@/types/gameplay';

import { ammoDumpOrderId } from '@/types/gameplay/GameSessionStatusEvents';

import { AmmoDumpShelf } from '../AmmoDumpShelf';
import { SWITCH_EQUIPMENT_COMMAND } from '../commands/facingCommands';
import { CommandButton } from '../TacticalActionDock.commandButton';

const order = (id: string, label: string) => (
  <CommandButton
    key={id}
    command={
      {
        id: `${SWITCH_EQUIPMENT_COMMAND}.${ammoDumpOrderId(id)}`,
        label,
        category: 'facing',
      } as unknown as ITacticalCommand
    }
    availability={{ available: true }}
    onActivate={jest.fn()}
  />
);

it('shows only the bin in a row and says the whole order aloud', () => {
  const dump = 'Dump Ammunition (LRM 20, Left Torso, 6 rounds)';
  const keep = 'Keep Ammunition (AC/20, Right Torso, 5 rounds)';
  const bins = [order('a', dump), order('b', keep)];
  render(
    <AmmoDumpShelf commands={bins.map((bin) => bin.props.command)}>
      {bins}
    </AmmoDumpShelf>,
  );
  expect(screen.getByTitle('Ammunition dump ordered')).toHaveAttribute(
    'data-ordered',
  );
  const row = (name: string) =>
    screen.getByRole('button', { name, hidden: true });

  expect(row(dump)).toHaveTextContent(/^LRM 20 · Left Torso · 6 rounds$/);
  expect(row(dump)).toHaveAttribute('title', dump);
  // A bin that is being emptied has the icon that takes an order back.
  expect(row(keep)).toHaveTextContent(/^AC\/20 · Right Torso · 5 rounds$/);
  expect(row(keep).querySelector('[data-icon-name="undo"]')).not.toBeNull();
  expect(row(dump).querySelector('svg')).toBeNull();
});
