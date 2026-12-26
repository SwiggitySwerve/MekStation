/**
 * The assignment control passes axe when open and when locked.
 */
import { render } from '@testing-library/react';

import { axe } from '@/__tests__/helpers/axe';

import { fullDesk, pilot } from '../../roster/__tests__/soloRosterFixture';
import { SoloAssignmentPanel } from '../SoloAssignmentPanel';

const desk = {
  ...fullDesk,
  pilots: [...fullDesk.pilots, pilot('p-rio', 'Rio Tan')],
};

describe('SoloAssignmentPanel accessibility', () => {
  it('has no axe violations when open or locked', async () => {
    const open = render(
      <SoloAssignmentPanel
        desk={desk}
        busy={false}
        onAssign={jest.fn()}
        onUnassign={jest.fn()}
        onReseat={jest.fn()}
      />,
    );
    expect(await axe(open.container)).toHaveNoViolations();
    open.unmount();
    const locked = render(
      <SoloAssignmentPanel
        desk={{
          ...desk,
          operation: { kind: 'unavailable', launchId: 'l-1', reason: 'gone' },
        }}
        busy={false}
        onAssign={jest.fn()}
        onUnassign={jest.fn()}
        onReseat={jest.fn()}
      />,
    );
    expect(await axe(locked.container)).toHaveNoViolations();
  });
});
