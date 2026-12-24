/**
 * Vault Identity Section
 *
 * Settings section for managing vault identity - create, view, unlock.
 * Integrates with the identity store and API endpoints.
 */

import React, { useEffect, useState, useCallback } from 'react';

import { Button, Input, LoadingState, Notice } from '@/components/ui';
import {
  useIdentitySelector,
  selectFriendCode,
} from '@/stores/useIdentityStore';

// =============================================================================
// Sub-components
// =============================================================================

/**
 * Create identity form for first-time setup
 */
function CreateIdentityForm({
  onSuccess,
}: {
  onSuccess: () => void;
}): React.ReactElement {
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const createIdentity = useIdentitySelector((state) => state.createIdentity);
  const loading = useIdentitySelector((state) => state.loading);
  const error = useIdentitySelector((state) => state.error);
  const clearError = useIdentitySelector((state) => state.clearError);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setLocalError(null);
      clearError();

      // Validate
      if (!displayName.trim()) {
        setLocalError('Display name is required');
        return;
      }

      if (password.length < 8) {
        setLocalError('Password must be at least 8 characters');
        return;
      }

      if (password !== confirmPassword) {
        setLocalError('Passwords do not match');
        return;
      }

      const success = await createIdentity(displayName.trim(), password);
      if (success) {
        onSuccess();
      }
    },
    [
      displayName,
      password,
      confirmPassword,
      createIdentity,
      clearError,
      onSuccess,
    ],
  );

  const displayError = localError || error;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Notice tone="info" title="Create Your Vault Identity">
        Your vault identity is used to sign and verify shared content. Choose a
        display name others will see and a password to protect your signing key.
      </Notice>

      <Notice>{displayError}</Notice>

      <Input
        label="Display Name"
        description="This name will appear on content you share with others."
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
        placeholder="Your name or alias"
        maxLength={100}
      />

      <div>
        <Input
          type="password"
          label="Password"
          description="Used to encrypt your private signing key. Choose a strong password."
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="At least 8 characters"
          aria-describedby="vault-password-warning"
        />
        <div id="vault-password-warning" className="mt-2">
          <Notice tone="warning">
            <strong>Warning:</strong> This password cannot be recovered or
            reset. If you forget it, you will not be able to unlock this vault
            identity.
          </Notice>
        </div>
      </div>

      <Input
        type="password"
        label="Confirm Password"
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        placeholder="Confirm your password"
      />

      <Button type="submit" variant="primary" fullWidth isLoading={loading}>
        {loading ? 'Creating Identity...' : 'Create Identity'}
      </Button>
    </form>
  );
}

/**
 * Unlock identity form
 */
function UnlockIdentityForm({
  displayName,
  onSuccess,
}: {
  displayName: string;
  onSuccess: () => void;
}): React.ReactElement {
  const [password, setPassword] = useState('');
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
        onSuccess();
      }
    },
    [password, unlockIdentity, clearError, onSuccess],
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Notice tone="warning" title="Vault Locked">
        Enter your password to unlock your vault identity as{' '}
        <strong>{displayName}</strong>.
      </Notice>

      <Notice>{error}</Notice>

      <Input
        type="password"
        label="Password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Enter your vault password"
        autoFocus
      />

      <Button
        type="submit"
        variant="primary"
        fullWidth
        disabled={!password}
        isLoading={loading}
      >
        {loading ? 'Unlocking...' : 'Unlock Vault'}
      </Button>
    </form>
  );
}

/**
 * Unlocked identity display
 */
function UnlockedIdentityDisplay(): React.ReactElement {
  const publicIdentity = useIdentitySelector((state) => state.publicIdentity);
  const lockIdentity = useIdentitySelector((state) => state.lockIdentity);
  const friendCode = useIdentitySelector(selectFriendCode);
  const [copied, setCopied] = useState(false);

  const handleCopyFriendCode = useCallback(async () => {
    if (friendCode) {
      await navigator.clipboard.writeText(friendCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [friendCode]);

  if (!publicIdentity) return <></>;

  return (
    <div className="space-y-4">
      <Notice
        tone="success"
        title={publicIdentity.displayName}
        action={
          <Button size="sm" onClick={lockIdentity}>
            Lock
          </Button>
        }
      >
        <p className="text-xs text-emerald-400">Vault Unlocked</p>
      </Notice>

      <div className="bg-surface-deep/50 border-border-theme-subtle rounded-lg border p-3">
        <div className="text-text-theme-secondary mb-1 text-xs">
          Your Friend Code
        </div>
        <div className="flex items-center justify-between">
          <code className="text-text-theme-primary font-mono text-sm tracking-wider">
            {friendCode}
          </code>
          <Button size="sm" onClick={handleCopyFriendCode}>
            {copied ? 'Copied!' : 'Copy'}
          </Button>
        </div>
        <p className="text-text-theme-muted mt-2 text-xs">
          Share this code with others so they can verify content you share.
        </p>
      </div>

      <div className="text-text-theme-secondary text-sm">
        <p>
          Your vault identity is used to sign content you export. Recipients can
          verify the authenticity of shared units, pilots, and forces.
        </p>
      </div>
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
  const isUnlocked = useIdentitySelector((state) => state.isUnlocked);
  const checkIdentity = useIdentitySelector((state) => state.checkIdentity);
  const loading = useIdentitySelector((state) => state.loading);

  // Check identity status on mount
  useEffect(() => {
    if (!initialized) {
      checkIdentity();
    }
  }, [initialized, checkIdentity]);

  // Loading state
  if (!initialized || loading) {
    return <LoadingState message="Loading vault identity..." />;
  }

  // No identity - show create form
  if (!hasIdentity) {
    return (
      <CreateIdentityForm
        onSuccess={() => {
          // Identity created and unlocked
        }}
      />
    );
  }

  // Has identity but locked - show unlock form
  if (!isUnlocked) {
    return (
      <UnlockIdentityForm
        displayName={publicIdentity?.displayName || 'Unknown'}
        onSuccess={() => {
          // Identity unlocked
        }}
      />
    );
  }

  // Identity unlocked - show status
  return <UnlockedIdentityDisplay />;
}
