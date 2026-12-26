import { useEffect, useId, useRef, useState } from 'react';

import { Button, Input, Notice } from '@/components/ui';
import { DISPLAY_NAME_MAX_LENGTH } from '@/services/vault/identityLimits';
import {
  useAsksPassword,
  useIdentitySelector,
} from '@/stores/useIdentityStore';

/**
 * The name others see this device's player under, and the way to change it.
 * A name nobody typed yet is shown here before anybody else sees it.
 */
export function DeviceName({
  className = '',
  localProfile = false,
  onRenamed,
  onEditingChange,
}: {
  readonly className?: string;
  /** A saved guest seat can have a different name from this device. */
  readonly localProfile?: boolean;
  readonly onRenamed?: () => void;
  readonly onEditingChange?: (editing: boolean) => void;
}): React.ReactElement | null {
  useAsksPassword();
  const name = useIdentitySelector(
    (state) => state.publicIdentity?.displayName ?? state.suggestedName,
  );
  const rename = useIdentitySelector((state) => state.rename);
  const loading = useIdentitySelector((state) => state.loading);
  const error = useIdentitySelector((state) => state.error);
  const [draft, setDraft] = useState<string | null>(null);
  const changeButton = useRef<HTMLButtonElement>(null);
  const wasChanging = useRef(false);
  const changing = draft !== null;
  const hintId = useId();
  const editing = changing && name !== null;
  useEffect(() => {
    if (!editing || !onEditingChange) return;
    onEditingChange(true);
    return () => onEditingChange(false);
  }, [editing, onEditingChange]);
  // The form is gone with what had the focus.
  useEffect(() => {
    if (wasChanging.current && !changing) changeButton.current?.focus();
    wasChanging.current = changing;
  }, [changing]);

  if (name === null) return null;
  if (!changing)
    return (
      <div
        data-testid="device-name"
        className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-sm ${className}`}
      >
        <span className="text-text-theme-secondary min-w-0 [overflow-wrap:anywhere]">
          {localProfile ? 'Local Profile · ' : 'You play as '}
          <strong className="text-text-theme-primary">{name}</strong>
          {!localProfile && '.'}
        </span>
        <Button ref={changeButton} onClick={() => setDraft(name)}>
          Change Name
        </Button>
      </div>
    );

  const typed = draft.trim();
  return (
    <form
      data-testid="device-name"
      className={`max-w-md ${className}`}
      onSubmit={(event) => {
        event.preventDefault();
        void rename(typed).then((renamed) => {
          if (!renamed) return;
          setDraft(null);
          onRenamed?.();
        });
      }}
    >
      <div className="flex flex-wrap items-end justify-end gap-2">
        <div className="min-w-0 flex-1 basis-full sm:basis-48">
          <Input
            label="Name on This Device"
            aria-describedby={onEditingChange ? hintId : undefined}
            variant="compact"
            value={draft}
            maxLength={DISPLAY_NAME_MAX_LENGTH}
            autoFocus
            autoComplete="off"
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
        <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant={onEditingChange ? 'primary' : 'secondary'}
          disabled={!typed || loading}
        >
          Save Name
        </Button>
      </div>
      {onEditingChange && (
        <p id={hintId} className="text-text-theme-secondary mt-2 text-sm">
          Saving updates your default name for joining and hosting. Names you
          typed stay as entered.
        </p>
      )}
      <Notice className="mt-2">{error}</Notice>
    </form>
  );
}
