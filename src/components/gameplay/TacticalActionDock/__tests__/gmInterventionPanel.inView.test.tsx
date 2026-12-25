import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import {
  GmInterventionConfirmationPanel,
  type IGmPreviewState,
} from '../TacticalActionDock.gmIntervention';

/** The dock scrolls, so the panel may open below what is visible. */
it('shows and focuses the form of each command, not on each edit', () => {
  const scroll = jest.fn();
  HTMLElement.prototype.scrollIntoView = scroll;
  const panel = (commandLabel: string, status: string) => (
    <GmInterventionConfirmationPanel
      previewState={
        {
          commandLabel,
          preview: { interventionId: 'one', status, conflicts: [] },
        } as unknown as IGmPreviewState
      }
      onCancel={jest.fn()}
    >
      <input aria-label="Armor" />
    </GmInterventionConfirmationPanel>
  );
  const { rerender } = render(panel('Set Damage (GM)', 'blocked'));
  expect(scroll).toHaveBeenCalledTimes(1);
  // From its first line: a form taller than the dock shows its fields.
  expect(scroll).toHaveBeenCalledWith({ block: 'start' });
  expect(screen.getByRole('dialog')).toHaveFocus();
  screen.getByLabelText('Armor').focus();
  rerender(panel('Set Damage (GM)', 'ready'));
  expect(scroll).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Armor')).toHaveFocus();
  rerender(panel('Set Initiative (GM)', 'ready'));
  expect(scroll).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('dialog')).toHaveFocus();
});
