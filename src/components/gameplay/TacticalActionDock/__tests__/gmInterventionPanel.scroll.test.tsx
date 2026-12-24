import { render } from '@testing-library/react';

import {
  GmInterventionConfirmationPanel,
  type IGmPreviewState,
} from '../TacticalActionDock.gmIntervention';

/** The dock scrolls, so the panel may open below what is visible. */
it('scrolls the panel into view for each command, not for each edit', () => {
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
    />
  );
  const { rerender } = render(panel('Set Damage (GM)', 'blocked'));
  expect(scroll).toHaveBeenCalledTimes(1);
  rerender(panel('Set Damage (GM)', 'ready'));
  expect(scroll).toHaveBeenCalledTimes(1);
  rerender(panel('Set Initiative (GM)', 'ready'));
  expect(scroll).toHaveBeenCalledTimes(2);
});
