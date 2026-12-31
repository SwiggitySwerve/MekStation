import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import { UnitPicker } from '../UnitPicker';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({ getIndex: async () => [] }),
}));

const atlas = {
  unitId: 'atlas-as7-d',
  designation: 'Atlas AS7-D',
  tonnage: 100,
  bv: 1897,
  pilot: null,
};
const picker = (needsPilots?: boolean) =>
  render(
    <UnitPicker
      side="player"
      title="Your Units"
      maxUnits={4}
      selectedUnits={[atlas]}
      needsPilots={needsPilots}
      onAdd={jest.fn()}
      onRemove={jest.fn()}
    />,
  );

it('says that a chosen unit needs a pilot, as before', () => {
  picker();
  expect(screen.getByTestId('player-selected-units')).toHaveTextContent(
    'pilot needed',
  );
});

it('never says it where the units need none', () => {
  picker(false);
  expect(screen.getByTestId('player-selected-units')).not.toHaveTextContent(
    'pilot needed',
  );
});

it('keeps Battle Value and its unit on one line', () => {
  picker(false);
  expect(screen.getByText('1,897 BV')).toHaveClass('whitespace-nowrap');
});

it('claims no Battle Value where the catalog gives none', () => {
  render(
    <UnitPicker
      side="player"
      title="Your Units"
      maxUnits={4}
      selectedUnits={[{ ...atlas, bv: 0 }]}
      onAdd={jest.fn()}
      onRemove={jest.fn()}
    />,
  );
  expect(screen.getByTestId('player-selected-units')).not.toHaveTextContent(
    'BV',
  );
});
