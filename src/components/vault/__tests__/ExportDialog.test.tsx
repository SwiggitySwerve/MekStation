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
    useIdentityStore.setState({
      publicIdentity: null,
      isUnlocked: false,
      asksPassword: true,
      ensureIdentity: async () => true,
    });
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

describe('ExportDialog without a password', () => {
  it('makes the identity and signs at the first press', async () => {
    useIdentityStore.setState(useIdentityStore.getInitialState(), true);
    const publicIdentity = { displayName: 'den-pc', friendCode: 'AB-CD' };
    const answers: Record<string, object> = {
      'GET /api/vault/identity': { hasIdentity: false, hasPassword: false },
      'POST /api/vault/identity': { publicIdentity },
      'POST /api/vault/sign': { success: true, bundle: {} },
    };
    const fetchMock = jest.fn(async (url: string, init?: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => answers[`${init?.method ?? 'GET'} ${url}`],
    }));
    global.fetch = fetchMock as unknown as typeof fetch;
    render(
      <ExportDialog
        isOpen
        onClose={jest.fn()}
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
    fireEvent.click(await screen.findByRole('button', { name: 'Export' }));
    expect(await screen.findByText('Export Complete')).toBeInTheDocument();
    const signed = fetchMock.mock.calls.at(-1)?.[1]?.body as string;
    expect(JSON.parse(signed)).not.toHaveProperty('password');
  });
});
