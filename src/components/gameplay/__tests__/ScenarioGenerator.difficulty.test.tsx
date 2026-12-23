import { fireEvent, render, screen } from '@testing-library/react';

import { ScenarioGenerator } from '../ScenarioGenerator';

it.each([
  ['Normal (100% BV)', '~2,000'],
  ['Extreme (200% BV)', '~4,000'],
])('shows %s while it aims for %s', (label, target) => {
  render(
    <ScenarioGenerator
      playerBV={2000}
      playerUnitCount={2}
      onGenerate={jest.fn()}
    />,
  );
  const select = screen.getByTestId<HTMLSelectElement>('difficulty-select');
  const option = screen.getByRole<HTMLOptionElement>('option', { name: label });

  // Normal is the opening choice; the other one is picked.
  if (!label.startsWith('Normal')) {
    fireEvent.change(select, { target: { value: option.value } });
  }

  expect(screen.getByText(/Target OpFor BV/)).toHaveTextContent(target);
  expect(select.selectedOptions[0]).toHaveTextContent(label);
});
