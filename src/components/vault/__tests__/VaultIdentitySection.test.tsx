/**
 * Vault identity creation copy: the password cannot be recovered, so the
 * create form must warn about that before the password is set.
 *
 * @spec openspec/changes/add-vault-sharing/specs/vault-sharing/spec.md
 */
import { render, screen } from '@testing-library/react';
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
});
