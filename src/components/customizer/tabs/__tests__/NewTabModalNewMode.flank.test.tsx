import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { UnitSetupForm } from '../UnitSetupForm';

it('shows upward-rounded movement on medium and assault vehicle templates', () => {
  render(<UnitSetupForm onCreateUnit={jest.fn()} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Vehicle' }));
  expect(
    screen.getByRole('radio', { name: 'Medium Vehicle' }).parentElement,
  ).toHaveTextContent('5/8 MP');
  expect(
    screen.getByRole('radio', { name: 'Assault Vehicle' }).parentElement,
  ).toHaveTextContent('3/5 MP');
});
