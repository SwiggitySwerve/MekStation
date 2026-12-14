/**
 * The roster panel passes axe with the dense details both closed and open.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { render } from '@testing-library/react';
import { axe } from 'jest-axe';

import { SoloRosterPanel } from '../SoloRosterPanel';
import { desk, fullDesk } from './soloRosterFixture';

describe('SoloRosterPanel accessibility', () => {
  it('has no axe violations with details closed and open', async () => {
    const { container } = render(<SoloRosterPanel desk={fullDesk} />);
    expect(await axe(container)).toHaveNoViolations();
    container
      .querySelectorAll('details')
      .forEach((details) => details.setAttribute('open', ''));
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no axe violations for an empty roster', async () => {
    const { container } = render(
      <SoloRosterPanel
        desk={{ ...desk([]), pilots: [], repairs: [], forces: [] }}
      />,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
