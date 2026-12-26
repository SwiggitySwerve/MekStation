import { useIdentityStore } from '../useIdentityStore';

const IDENTITY = {
  ...useIdentityStore.getInitialState(),
  initialized: true,
  hasIdentity: true,
};

/** The player of these tests chose to have a password on their identity. */
export function protectIdentity(): void {
  useIdentityStore.setState({ ...IDENTITY, asksPassword: true });
}

/** This device's identity is there and needs no password; nobody is asked. */
export function openIdentity(): void {
  useIdentityStore.setState({
    ...IDENTITY,
    publicIdentity: { displayName: 'den-pc', publicKey: 'cA', friendCode: 'A' },
    asksPassword: false,
    isUnlocked: true,
    ensureIdentity: async () => true,
  });
}
