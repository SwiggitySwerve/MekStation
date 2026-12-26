/**
 * The identity of this device in Settings: its name, the friend code and the
 * password somebody may want on it. With one, the section is locked until the
 * password was typed.
 */

import React, { useEffect, useState, useCallback, useId } from 'react';

import { Button, Input, LoadingState, Notice } from '@/components/ui';
import { newPasswordError } from '@/services/vault/identityLimits';
import {
  ONLY_ITS_OWN_COMPUTER,
  PASSWORD_NEEDED,
} from '@/services/vault/passwordNeeded';
import {
  useIdentitySelector,
  usePasswordRefresh,
  selectFriendCode,
} from '@/stores/useIdentityStore';

import { DeviceName } from './DeviceName';

// =============================================================================
// Sub-components
// =============================================================================

const vaultGroupClasses =
  'bg-surface-deep/50 border-border-theme-subtle rounded-lg border p-3';

/** Gives the identity a password. */
function SetPasswordForm({
  onClose,
}: {
  /** Absent where a password has to be set. */
  readonly onClose?: () => void;
}): React.ReactElement {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const changePassword = useIdentitySelector((state) => state.changePassword);
  const loading = useIdentitySelector((state) => state.loading);
  const error = useIdentitySelector((state) => state.error);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const problem = newPasswordError(password);
    if (problem) {
      setLocalError(problem);
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match');
      return;
    }
    setLocalError(null);
    if (await changePassword({ newPassword: password })) onClose?.();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="space-y-4"
      aria-label="Set a Password"
    >
      <Notice>{localError ?? error}</Notice>
      <Input
        type="password"
        label="New Password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="At least 8 characters"
        autoComplete="new-password"
        autoFocus
        aria-describedby="vault-password-warning"
      />
      <div id="vault-password-warning">
        <Notice tone="warning">
          <strong>Warning:</strong> This password cannot be recovered or reset.
          If you forget it, you can no longer play or sign as this identity.
        </Notice>
      </div>
      <Input
        type="password"
        label="Confirm Password"
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        autoComplete="new-password"
      />
      <div className="flex justify-end gap-2">
        {onClose && (
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        )}
        <Button type="submit" variant="primary" isLoading={loading}>
          Save Password
        </Button>
      </div>
    </form>
  );
}

/** Removes the password; the identity and all it signed stay the same. */
function RemovePasswordForm({
  onClose,
}: {
  readonly onClose: () => void;
}): React.ReactElement {
  const warningId = useId();
  const reasonId = useId();
  const [password, setPassword] = useState('');
  const changePassword = useIdentitySelector((state) => state.changePassword);
  const loading = useIdentitySelector((state) => state.loading);
  const error = useIdentitySelector((state) => state.error);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void changePassword({ currentPassword: password }).then((changed) => {
          if (changed) onClose();
        });
      }}
      className={`${vaultGroupClasses} space-y-2`}
      aria-label="Remove Password"
    >
      <div>
        <h2 className="text-text-theme-primary text-base font-semibold">
          Remove Password?
        </h2>
        <div
          id={warningId}
          className="text-text-theme-secondary space-y-1 text-sm"
        >
          <p>Anyone on this computer could play as you.</p>
          <p>
            Set a password again before using your profile in an older version.
          </p>
        </div>
      </div>
      <Notice>{error}</Notice>
      <div>
        <Input
          type="password"
          label="Current Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          aria-describedby={warningId}
          autoFocus
        />
        <p id={reasonId} className="text-text-theme-secondary mt-1 text-sm">
          Enter your current password to confirm.
        </p>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="danger"
          aria-describedby={`${reasonId} ${warningId}`}
          disabled={!password}
          isLoading={loading}
        >
          Remove Password
        </Button>
      </div>
    </form>
  );
}

/** Whether MekStation asks for a password, and the way to change that. */
function PasswordChoice(): React.ReactElement {
  const asksPassword = useIdentitySelector((state) => state.asksPassword);
  const clearError = useIdentitySelector((state) => state.clearError);
  const [open, setOpen] = useState(false);
  const close = (): void => {
    clearError();
    setOpen(false);
  };
  if (open)
    return asksPassword ? (
      <RemovePasswordForm onClose={close} />
    ) : (
      <SetPasswordForm onClose={close} />
    );
  return (
    <div className="space-y-2">
      <p className="text-text-theme-secondary text-sm">
        {asksPassword
          ? 'MekStation asks for your password when you play or share with others.'
          : 'You need no password. Anybody who uses MekStation on this computer can play as you, or replace a co-op seat set up here.'}
      </p>
      <Button
        variant={asksPassword ? 'danger' : 'secondary'}
        onClick={() => setOpen(true)}
      >
        {asksPassword ? 'Remove Password' : 'Set a Password'}
      </Button>
    </div>
  );
}

/**
 * Unlock identity form
 */
function UnlockIdentityForm({
  displayName,
}: {
  displayName: string;
}): React.ReactElement {
  usePasswordRefresh();
  const [password, setPassword] = useState('');
  const reasonId = useId();
  const unlockIdentity = useIdentitySelector((state) => state.unlockIdentity);
  const loading = useIdentitySelector((state) => state.loading);
  const error = useIdentitySelector((state) => state.error);
  const clearError = useIdentitySelector((state) => state.clearError);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      clearError();

      const success = await unlockIdentity(password);
      if (success) {
        setPassword('');
      }
    },
    [password, unlockIdentity, clearError],
  );

  return (
    <form onSubmit={handleSubmit} className="max-w-md space-y-4">
      <div id={reasonId}>
        <Notice tone="warning" title="Vault Locked">
          Enter your password to unlock your vault identity as{' '}
          <strong>{displayName}</strong>.
        </Notice>
      </div>

      <Notice>{error}</Notice>

      <Input
        type="password"
        label="Password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Enter your vault password"
        autoFocus
      />

      <div className="flex justify-end">
        <Button
          type="submit"
          variant="primary"
          disabled={!password}
          aria-describedby={password ? undefined : reasonId}
          isLoading={loading}
        >
          {loading ? 'Unlocking...' : 'Unlock Vault'}
        </Button>
      </div>
    </form>
  );
}

/** The code others check shared content by. */
function FriendCode({ code }: { readonly code: string }): React.ReactElement {
  const [copied, setCopied] = useState(false);

  const handleCopyFriendCode = useCallback(async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [code]);

  return (
    <div className={vaultGroupClasses}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-text-theme-secondary text-sm">
            Your Friend Code
          </div>
          <code className="text-text-theme-primary font-mono text-sm tracking-wider">
            {code}
          </code>
        </div>
        <Button onClick={handleCopyFriendCode}>
          {copied ? 'Copied!' : 'Copy'}
        </Button>
      </div>
      <p className="text-text-theme-secondary mt-1 text-sm">
        Others use this code to verify what you share.
      </p>
    </div>
  );
}

// =============================================================================
// Main Component
// =============================================================================

export function VaultIdentitySection(): React.ReactElement {
  const initialized = useIdentitySelector((state) => state.initialized);
  const hasIdentity = useIdentitySelector((state) => state.hasIdentity);
  const publicIdentity = useIdentitySelector((state) => state.publicIdentity);
  const asksPassword = useIdentitySelector((state) => state.asksPassword);
  const lacksPassword = useIdentitySelector((state) => state.lacksPassword);
  const isUnlocked = useIdentitySelector((state) => state.isUnlocked);
  const error = useIdentitySelector((state) => state.error);
  const checkIdentity = useIdentitySelector((state) => state.checkIdentity);
  const lockIdentity = useIdentitySelector((state) => state.lockIdentity);
  const friendCode = useIdentitySelector(selectFriendCode);

  // Check identity status on mount
  useEffect(() => {
    if (!initialized) void checkIdentity();
  }, [initialized, checkIdentity]);

  // Only the first check replaces the section: a form keeps what was typed
  // while its own request runs.
  if (!initialized) {
    return <LoadingState message="Loading vault identity..." />;
  }

  if (asksPassword === null) {
    return (
      <Notice
        action={<Button onClick={() => void checkIdentity()}>Try Again</Button>}
      >
        {error ?? 'Your identity could not be read.'}
      </Notice>
    );
  }

  if (lacksPassword) {
    return (
      <div className="max-w-md space-y-4">
        <Notice tone="warning">
          {hasIdentity ? ONLY_ITS_OWN_COMPUTER : PASSWORD_NEEDED}
        </Notice>
        {!hasIdentity && <SetPasswordForm />}
      </div>
    );
  }

  // Has identity but locked - show unlock form
  if (asksPassword && !isUnlocked) {
    return (
      <UnlockIdentityForm
        displayName={publicIdentity?.displayName || 'Unknown'}
      />
    );
  }

  return (
    <div className="max-w-md space-y-3 sm:space-y-4">
      {asksPassword && (
        <Notice
          tone="success"
          action={<Button onClick={lockIdentity}>Lock</Button>}
        >
          Vault Unlocked
        </Notice>
      )}
      <DeviceName />
      {!hasIdentity && (
        <p className="text-text-theme-secondary text-sm">
          Other players see this name. MekStation makes your identity by itself
          when you first play or share with others.
        </p>
      )}
      {friendCode && <FriendCode code={friendCode} />}
      <PasswordChoice />
    </div>
  );
}
