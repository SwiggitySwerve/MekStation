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
      name={forceRef.forceName}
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

it('only names the late units where the turns are not to be changed', () => {
  render(
    <ForceCard
      title="Player Force"
      name={forceRef.forceName}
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
