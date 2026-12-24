import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { ViewModeToggle } from '@/components/ui/ViewModeToggle';

describe('ViewModeToggle', () => {
  it('marks only the current view as pressed', () => {
    render(<ViewModeToggle mode="table" onChange={() => {}} />);

    for (const [view, pressed] of [
      ['list', 'false'],
      ['table', 'true'],
      ['grid', 'false'],
    ]) {
      expect(
        screen.getByRole('button', { name: `Switch to ${view} view` }),
      ).toHaveAttribute('aria-pressed', pressed);
    }
  });

  it('reports the view the player picks', () => {
    const onChange = jest.fn();
    render(<ViewModeToggle mode="table" onChange={onChange} />);

    for (const view of ['grid', 'list', 'table']) {
      fireEvent.click(
        screen.getByRole('button', { name: `Switch to ${view} view` }),
      );
      expect(onChange).toHaveBeenLastCalledWith(view);
    }
  });
});
