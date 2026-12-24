/**
 * Exporting signs with the vault identity, so a locked vault gets an
 * explanation in place of the signing form.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { ExportDialog } from '@/components/vault/ExportDialog';
import { useIdentityStore } from '@/stores/useIdentityStore';

describe('ExportDialog with a locked vault', () => {
  it('asks the player to unlock and offers only Close', () => {
    useIdentityStore.setState({ publicIdentity: null, isUnlocked: false });
    const onClose = jest.fn();

    render(
      <ExportDialog
        isOpen
        onClose={onClose}
        contentType="unit"
        content={{
          id: 'atlas',
          name: 'Atlas AS7-D',
          chassis: 'Atlas',
          model: 'AS7-D',
          data: {},
        }}
      />,
    );

    expect(
      screen.getByText(/need to unlock your vault identity/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText('Enter your vault password'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Export' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Close', { selector: 'button' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
