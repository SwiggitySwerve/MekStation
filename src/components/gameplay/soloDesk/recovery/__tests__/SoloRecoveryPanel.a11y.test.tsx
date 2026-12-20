/**
 * The recovery section passes axe while choosing, reviewing and when blocked.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';

import { SoloRecoveryPanel } from '../SoloRecoveryPanel';
import { REST_ID, SERVICE_ID, recoveryDesk } from './soloRecoveryFixture';

describe('SoloRecoveryPanel accessibility', () => {
  it('has no axe violations while choosing, reviewing or blocked', async () => {
    const { container, getByTestId } = render(
      <SoloRecoveryPanel
        desk={recoveryDesk}
        busy={false}
        onRecover={jest.fn(() => Promise.resolve(true))}
      />,
    );
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.selectOptions(getByTestId('recovery-choice'), SERVICE_ID);
    expect(await axe(container)).toHaveNoViolations();
    await userEvent.selectOptions(getByTestId('recovery-choice'), REST_ID);
    expect(await axe(container)).toHaveNoViolations();
  });
});
