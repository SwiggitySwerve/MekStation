/** The turn each unit arrives, set on the pre-battle page. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import type { IForceReference } from '@/types/encounter';
import type { IForce } from '@/types/force';

import { ForcePosition } from '@/types/force';

import { ForceCard } from '../PreBattlePage.sections';

const force = {
  id: 'force-1',
  assignments: ['a', 'b'].map((id, index) => ({
    id,
    pilotId: null,
    unitId: `unit-${id}`,
    position: ForcePosition.Member,
    slot: index + 1,
  })),
} as unknown as IForce;
const forceRef: IForceReference = {
  forceId: 'force-1',
  forceName: 'Lance',
  totalBV: 1000,
  unitCount: 2,
};

function Card({ onChange }: { readonly onChange: (next: object) => void }) {
  const [arrivals, setArrivals] = useState<Readonly<Record<string, number>>>({
    b: 6,
  });
  return (
    <ForceCard
      title="Player Force"
      forceRef={forceRef}
      force={force}
      side="player"
      arrivals={arrivals}
      onArrivals={(next) => {
        setArrivals(next);
        onChange(next);
      }}
    />
  );
}

it('sets and clears the turn of one unit and keeps the others', () => {
  const onChange = jest.fn();
  render(<Card onChange={onChange} />);
  const first = screen.getByLabelText('Slot 1: Arrives on Turn');
  expect(first).toHaveDisplayValue('');
  expect(screen.getByLabelText('Slot 2: Arrives on Turn')).toHaveDisplayValue(
    '6',
  );
  fireEvent.change(first, { target: { value: '4' } });
  expect(onChange).toHaveBeenLastCalledWith({ a: 4, b: 6 });
  fireEvent.change(first, { target: { value: '' } });
  expect(onChange).toHaveBeenLastCalledWith({ b: 6 });
});

it('starts only an aircraft on the ground, and names it once it is settled', () => {
  const onOnGround = jest.fn();
  const mixed = {
    ...force,
    assignments: force.assignments.map((slot) =>
      slot.id === 'b' ? { ...slot, unitId: 'aerospace:stuka' } : slot,
    ),
  };
  const card = (props: object) => (
    <ForceCard
      title="Player Force"
      forceRef={forceRef}
      force={mixed}
      side="player"
      {...props}
    />
  );
  const { rerender } = render(card({ onGround: ['x'], onOnGround }));
  // The 'Mech in slot a has no such choice.
  fireEvent.click(screen.getByLabelText('On the Ground'));
  expect(onOnGround).toHaveBeenLastCalledWith(['x', 'b']);
  rerender(card({ onGround: ['x', 'b'], onOnGround }));
  fireEvent.click(screen.getByLabelText('On the Ground'));
  expect(onOnGround).toHaveBeenLastCalledWith(['x']);
  rerender(card({ onGround: ['b'] }));
  expect(screen.getByTestId('on-ground-b')).toHaveTextContent(
    'Starts on the Ground',
  );
});

it('only names the late units where the turns are not to be changed', () => {
  render(
    <ForceCard
      title="Player Force"
      forceRef={forceRef}
      force={force}
      side="player"
      arrivals={{ b: 6 }}
    />,
  );
  expect(screen.queryByRole('spinbutton')).toBeNull();
  expect(screen.queryByTestId('arrival-a')).toBeNull();
  expect(screen.getByTestId('arrival-b')).toHaveTextContent(
    'Arrives on Turn 6',
  );
});
