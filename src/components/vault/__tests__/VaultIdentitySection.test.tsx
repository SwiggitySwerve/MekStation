/**
 * Vault identity creation copy: the password cannot be recovered, so the
 * create form must warn about that before the password is set.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { VaultIdentitySection } from '@/components/vault/VaultIdentitySection';
import { useIdentityStore } from '@/stores/useIdentityStore';

describe('VaultIdentitySection create form', () => {
  beforeEach(() => {
    useIdentityStore.setState({
      initialized: true,
      hasIdentity: false,
      publicIdentity: null,
      isUnlocked: false,
      loading: false,
      error: null,
    });
  });

  it('warns that the vault password cannot be recovered', () => {
    render(<VaultIdentitySection />);

    expect(
      screen.getByText(/password cannot be recovered/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Create Identity' }),
    ).toBeEnabled();
  });

  it('links the recovery warning to the password field as its description', () => {
    const { container } = render(<VaultIdentitySection />);
    const [password] = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="password"]'),
    );

    expect(password).toHaveAccessibleDescription(
      /password cannot be recovered/i,
    );
  });

  it('keeps what was typed while creating and after a refusal', async () => {
    let answer!: (response: unknown) => void;
    global.fetch = jest.fn(
      () => new Promise((resolve) => (answer = resolve)),
    ) as unknown as typeof fetch;
    render(<VaultIdentitySection />);
    const type = (label: string, value: string): void => {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    };
    type('Display Name', 'Ace');
    type('Password', 'password123');
    type('Confirm Password', 'password123');
    fireEvent.click(screen.getByRole('button', { name: 'Create Identity' }));

    expect(
      screen.getByRole('button', { name: /Creating Identity/ }),
    ).toBeInTheDocument();

    answer({ ok: false, json: async () => ({ error: 'Vault is read only' }) });

    expect(await screen.findByText('Vault is read only')).toBeInTheDocument();
    expect(screen.getByLabelText('Display Name')).toHaveValue('Ace');
    expect(screen.getByLabelText('Password')).toHaveValue('password123');
    expect(screen.getByLabelText('Confirm Password')).toHaveValue(
      'password123',
    );
  });
});
