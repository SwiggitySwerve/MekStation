import { PASSWORD_NEEDED } from '@/services/vault/passwordNeeded';

import { ensureNoPassword, useIdentityStore } from '../useIdentityStore';

const PUBLIC = { displayName: 'Den', publicKey: 'cHVi', friendCode: 'AAAA' };
const NONE = {
  hasIdentity: false,
  publicIdentity: null,
  hasPassword: false,
  suggestedName: 'den-pc',
};
const OPEN = { hasIdentity: true, publicIdentity: PUBLIC, hasPassword: false };
const LOCKED = { ...OPEN, hasPassword: true };

const store = () => useIdentityStore.getState();
const initial = store();
const request = jest.fn<Promise<Response>, [string, RequestInit?]>();

/** Answers the requests in this order. */
function answers(...bodies: readonly (readonly [number, unknown])[]): void {
  for (const [status, body] of bodies)
    request.mockResolvedValueOnce({
      ok: status < 400,
      status,
      json: async () => body,
    } as Response);
}
const sent = () =>
  request.mock.calls.map(([url, init]) => [
    init?.method ?? 'GET',
    url,
    ...(init?.body ? [JSON.parse(init.body as string)] : []),
  ]);

beforeEach(() => {
  request.mockReset();
  global.fetch = request as unknown as typeof fetch;
  useIdentityStore.setState(initial, true);
});

describe('the identity of this device', () => {
  it('is made by itself, without a name or password from the player', async () => {
    answers([200, NONE], [201, { success: true, publicIdentity: PUBLIC }]);
    await expect(ensureNoPassword('Type it.')).resolves.toBeUndefined();
    expect(sent()).toEqual([
      ['GET', '/api/vault/identity'],
      ['POST', '/api/vault/identity', {}],
    ]);
    expect(store()).toMatchObject({
      hasIdentity: true,
      publicIdentity: PUBLIC,
      asksPassword: false,
      isUnlocked: true,
    });
  });

  it('is shown by name before it is made', async () => {
    answers([200, NONE]);
    await store().checkIdentity();
    expect(sent()).toHaveLength(1);
    expect(store()).toMatchObject({
      hasIdentity: false,
      suggestedName: 'den-pc',
      isUnlocked: false,
    });
  });

  it('is taken as it is when another window made it first', async () => {
    answers([200, NONE], [409, { error: 'Identity already exists.' }]);
    answers([200, OPEN]);
    await expect(store().ensureIdentity()).resolves.toBe(true);
    expect(store()).toMatchObject({ publicIdentity: PUBLIC, error: null });
  });

  it('asks for the password only when it has one', async () => {
    answers([200, LOCKED]);
    await expect(ensureNoPassword('Type it.')).rejects.toThrow('Type it.');
    expect(store()).toMatchObject({ asksPassword: true, isUnlocked: false });
    answers([200, LOCKED]);
    await expect(ensureNoPassword('Type it.')).rejects.toThrow('Type it.');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('says what is wrong, and asks for no password, when nobody answers', async () => {
    request.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(ensureNoPassword('Type it.')).rejects.toThrow(
      'Check that MekStation is running',
    );
    expect(store()).toMatchObject({ asksPassword: null, loading: false });
  });

  it('gets the name the player chose, before and after it is made', async () => {
    const renamed = { ...PUBLIC, displayName: 'Rook' };
    useIdentityStore.setState({ asksPassword: false });
    answers([201, { success: true, publicIdentity: renamed }]);
    await expect(store().rename('Rook')).resolves.toBe(true);
    answers([200, { success: true }]);
    await expect(store().rename('Bishop')).resolves.toBe(true);
    expect(sent()).toEqual([
      ['POST', '/api/vault/identity', { displayName: 'Rook' }],
      ['PATCH', '/api/vault/identity', { displayName: 'Bishop' }],
    ]);
    expect(store().publicIdentity).toEqual({
      ...PUBLIC,
      displayName: 'Bishop',
    });
  });

  it('can be given a password and have it taken off again', async () => {
    useIdentityStore.setState({ hasIdentity: true, asksPassword: false });
    answers([200, { success: true, hasPassword: true }]);
    await expect(
      store().changePassword({ newPassword: 'long enough' }),
    ).resolves.toBe(true);
    expect(store()).toMatchObject({ asksPassword: true, isUnlocked: true });

    answers([401, { error: 'Wrong password.' }], [200, LOCKED]);
    await expect(
      store().changePassword({ currentPassword: 'nope' }),
    ).resolves.toBe(false);
    expect(store()).toMatchObject({
      asksPassword: true,
      error: 'Wrong password.',
    });

    answers([200, { success: true, hasPassword: false }]);
    await store().changePassword({ currentPassword: 'long enough' });
    expect(store()).toMatchObject({ asksPassword: false, isUnlocked: true });
  });

  it('is locked here as well when another window gave it a password first', async () => {
    useIdentityStore.setState({
      hasIdentity: true,
      asksPassword: false,
      isUnlocked: true,
    });
    answers([409, { error: 'Another window was first.' }], [200, LOCKED]);
    await expect(
      store().changePassword({ newPassword: 'long enough' }),
    ).resolves.toBe(false);
    expect(store()).toMatchObject({
      asksPassword: true,
      isUnlocked: false,
      error: 'Another window was first.',
    });
  });

  it('is made with a password where other computers reach MekStation', async () => {
    answers([200, { ...NONE, needsPassword: true }]);
    await expect(ensureNoPassword('Type it.')).rejects.toThrow(PASSWORD_NEEDED);
    expect(store()).toMatchObject({ asksPassword: true, lacksPassword: true });

    answers([201, { success: true, publicIdentity: PUBLIC }]);
    await store().changePassword({ newPassword: 'long enough' });
    expect(sent().at(-1)).toEqual([
      'POST',
      '/api/vault/identity',
      { password: 'long enough' },
    ]);
    expect(store()).toMatchObject({
      asksPassword: true,
      lacksPassword: false,
      isUnlocked: true,
    });
  });
});

it('reports a conflicting first rename and shows the other window’s name', async () => {
  answers([409, { error: 'Identity already exists.' }], [200, OPEN]);
  expect(await store().rename('Rook')).toBe(false);
  expect(store().publicIdentity).toEqual(PUBLIC);
  expect(store().error).toMatch(/another window/i);
  answers([200, { success: true }]);
  expect(await store().rename('Rook')).toBe(true);
  expect(sent().at(-1)).toEqual([
    'PATCH',
    '/api/vault/identity',
    { displayName: 'Rook' },
  ]);
  expect(store().publicIdentity?.displayName).toBe('Rook');
});
it('checks again on retry after another window removed the password', async () => {
  answers([200, LOCKED], [200, OPEN]);
  await store().checkIdentity();
  await expect(ensureNoPassword('Type it.')).resolves.toBeUndefined();
  expect(store().asksPassword).toBe(false);
});
