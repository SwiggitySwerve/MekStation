/** The identity of this device in Settings: its name and its password. */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import { buttonClasses } from '@/components/ui';
import { VaultIdentitySection } from '@/components/vault/VaultIdentitySection';
import { useIdentityStore } from '@/stores/useIdentityStore';

const PUBLIC = { displayName: 'den-pc', publicKey: 'cA', friendCode: 'AB-CD' };
const request = jest.fn<Promise<unknown>, [string, RequestInit?]>();
const answer = (status: number, body: object) =>
  request.mockResolvedValueOnce({
    ok: status < 400,
    status,
    json: async () => body,
  });
const type = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const press = (name: string): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};

beforeEach(() => {
  request.mockReset();
  global.fetch = request as unknown as typeof fetch;
  useIdentityStore.setState({
    ...useIdentityStore.getInitialState(),
    initialized: true,
    hasIdentity: true,
    publicIdentity: PUBLIC,
    asksPassword: false,
    isUnlocked: true,
  });
});

it('shows the name a new device gets, without asking for anything', async () => {
  useIdentityStore.setState(useIdentityStore.getInitialState(), true);
  answer(200, {
    hasIdentity: false,
    publicIdentity: null,
    hasPassword: false,
    suggestedName: 'den-pc',
  });
  render(<VaultIdentitySection />);
  expect(await screen.findByTestId('device-name')).toHaveTextContent(
    'You play as den-pc.',
  );
  expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Your Friend Code')).toBeNull();
});

it('keeps Save Password as the only submit action and cancels without saving', () => {
  render(<VaultIdentitySection />);
  press('Set a Password');
  const form = within(screen.getByRole('form', { name: 'Set a Password' }));
  const cancel = form.getByRole('button', { name: 'Cancel' });
  expect(cancel).toHaveProperty('type', 'button');
  expect(form.getByRole('button', { name: 'Save Password' })).toHaveProperty(
    'type',
    'submit',
  );
  type('New Password', 'password123');
  type('Confirm Password', 'password123');
  fireEvent.click(cancel);
  expect(request).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('New Password')).toBeNull();
});

it('sets a password only typed twice alike, after the warning', async () => {
  render(<VaultIdentitySection />);
  expect(screen.getByText('AB-CD')).toBeVisible();
  press('Set a Password');
  expect(screen.getByLabelText('New Password')).toHaveAccessibleDescription(
    /cannot be recovered/i,
  );
  type('New Password', 'password123');
  type('Confirm Password', 'password124');
  press('Save Password');
  expect(screen.getByText('Passwords do not match')).toBeVisible();
  expect(request).not.toHaveBeenCalled();

  // A refusal keeps what was typed.
  answer(400, { error: 'Not now' });
  answer(200, {
    hasIdentity: true,
    publicIdentity: PUBLIC,
    hasPassword: false,
  });
  type('Confirm Password', 'password123');
  press('Save Password');
  expect(await screen.findByText('Not now')).toBeVisible();
  expect(screen.getByLabelText('New Password')).toHaveValue('password123');

  answer(200, { hasPassword: true });
  press('Save Password');
  expect(await screen.findByText('Vault Unlocked')).toBeVisible();
  expect(JSON.parse(request.mock.calls[2]?.[1]?.body as string)).toEqual({
    newPassword: 'password123',
  });
});

it('groups the risks with the current password and lets the player cancel without removing it', () => {
  useIdentityStore.setState({ asksPassword: true });
  render(<VaultIdentitySection />);
  press('Remove Password');
  const form = within(screen.getByRole('form', { name: 'Remove Password' }));
  expect(form.getByRole('heading', { name: 'Remove Password?' })).toBeVisible();
  const field = form.getByLabelText('Current Password');
  expect(field).toHaveFocus();
  expect(field).toHaveAccessibleDescription(
    /play as you.*set a password again before using your profile in an older version/i,
  );
  const confirm = form.getByRole('button', { name: 'Remove Password' });
  expect(confirm).toBeDisabled();
  expect(confirm).toHaveAccessibleDescription(/enter your current password/i);
  expect(form.getByText(/enter your current password/i)).toBeVisible();

  type('Current Password', 'password123');
  expect(confirm).toBeEnabled();
  expect(confirm).toHaveClass(buttonClasses('danger'));
  const cancel = form.getByRole('button', { name: 'Cancel' });
  expect(cancel).toHaveClass(buttonClasses('ghost'));
  fireEvent.click(cancel);
  expect(request).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Current Password')).toBeNull();
  expect(screen.getByRole('button', { name: 'Remove Password' })).toBeVisible();
  press('Remove Password');
  expect(screen.getByLabelText('Current Password')).toHaveValue('');
});

it('removes the password only with the current one', async () => {
  useIdentityStore.setState({ asksPassword: true });
  render(<VaultIdentitySection />);
  press('Remove Password');
  expect(screen.getByText(/older version/i)).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Remove Password' }),
  ).toHaveAccessibleDescription(/current password/i);
  answer(401, { error: 'Wrong password.' });
  answer(200, { hasIdentity: true, publicIdentity: PUBLIC, hasPassword: true });
  type('Current Password', 'nope');
  press('Remove Password');
  expect(await screen.findByText('Wrong password.')).toBeVisible();

  answer(200, { hasPassword: false });
  type('Current Password', 'password123');
  press('Remove Password');
  await waitFor(() => expect(screen.queryByText('Vault Unlocked')).toBeNull());
  expect(screen.getByRole('button', { name: 'Set a Password' })).toBeVisible();
  expect(JSON.parse(request.mock.calls[2]?.[1]?.body as string)).toEqual({
    currentPassword: 'password123',
  });
});

it('says why it needs a password over a network, and makes the identity with one', async () => {
  useIdentityStore.setState(useIdentityStore.getInitialState(), true);
  const state = { hasIdentity: false, hasPassword: false, needsPassword: true };
  answer(200, { ...state, publicIdentity: null, suggestedName: 'Player' });
  render(<VaultIdentitySection />);
  expect(
    await screen.findByText(/Other computers can reach this MekStation/),
  ).toBeVisible();
  type('New Password', 'password123');
  type('Confirm Password', 'password123');
  answer(201, { publicIdentity: PUBLIC });
  press('Save Password');
  expect(await screen.findByText('Vault Unlocked')).toBeVisible();
  expect(screen.queryByText(/Other computers can reach/)).toBeNull();
});

it('says that only its own computer can give an open identity a password', async () => {
  useIdentityStore.setState({ asksPassword: true, lacksPassword: true });
  render(<VaultIdentitySection />);
  expect(
    screen.getByText(/only be set or taken off on the computer/),
  ).toBeVisible();
  expect(screen.queryByLabelText('New Password')).toBeNull();
});

it('says what a missing password means for the seats at this computer', () => {
  render(<VaultIdentitySection />);
  expect(screen.getByText(/play as you/)).toHaveTextContent(
    'or replace a co-op seat set up here',
  );
});

it('stays locked until the password was typed', async () => {
  useIdentityStore.setState({ asksPassword: true, isUnlocked: false });
  render(<VaultIdentitySection />);
  expect(screen.queryByRole('button', { name: 'Change Name' })).toBeNull();
  answer(200, { publicIdentity: PUBLIC });
  type('Password', 'password123');
  press('Unlock Vault');
  expect(await screen.findByText('Vault Unlocked')).toBeVisible();
});

it('offers to try again when the identity could not be read', async () => {
  useIdentityStore.setState(useIdentityStore.getInitialState(), true);
  request.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  render(<VaultIdentitySection />);
  await screen.findByText(/Your identity could not be read/);
  answer(200, {
    hasIdentity: true,
    publicIdentity: PUBLIC,
    hasPassword: false,
  });
  press('Try Again');
  expect(await screen.findByTestId('device-name')).toHaveTextContent('den-pc');
});
