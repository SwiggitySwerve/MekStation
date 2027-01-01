import Link from 'next/link';

import { LocalSeatRequestError } from '@/lib/campaign/coop/localSeatCredentialStore';

/** Whether a co-op sign-in failed because this computer has no identity yet. */
export function isVaultIdentityRequired(error: unknown): boolean {
  return (
    error instanceof LocalSeatRequestError &&
    error.code === 'OPERATOR_IDENTITY_REQUIRED'
  );
}

/** Follows the message of such a failure, in the same sentence line. */
export function VaultSetupLink(): React.ReactElement {
  return (
    <>
      {' '}
      <Link
        prefetch={false}
        href="/settings#vault"
        className="font-normal underline underline-offset-2"
      >
        Set up your vault identity in Settings
      </Link>
    </>
  );
}
