import Link from 'next/link';

/** Where a player without a vault identity makes one, beside every password. */
export function IdentitySetupLink({
  className = '',
}: {
  readonly className?: string;
}): React.ReactElement {
  return (
    <Link
      href="/settings#vault"
      className={`text-text-theme-secondary hover:text-accent inline-flex min-h-9 items-center text-sm underline pointer-coarse:min-h-11 ${className}`}
    >
      First time here? Set up your identity in Settings.
    </Link>
  );
}
