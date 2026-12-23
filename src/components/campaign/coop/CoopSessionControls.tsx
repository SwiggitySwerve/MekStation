import React, { useId, useRef, useState } from 'react';

import { Button } from '@/components/ui';
import {
  endHostedCoopSession,
  hostOpenCampaign,
  needsHostSignIn,
} from '@/stores/campaign/coopSessionActions';
import {
  getCoopMatchId,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

import { useDialogFocus } from './useDialogFocus';

/**
 * The dashboard's co-op switch: End Session for the host of a co-op
 * campaign, Host Co-op Session for a single-player one, nothing for a guest.
 */
export function CoopSessionControls({
  coopSession,
}: {
  readonly coopSession?: ICoopSession;
}): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  if (coopSession?.mode === 'guest') return null;
  const hosting = coopSession !== undefined;

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label="Co-op session"
      data-testid="coop-session-controls"
      className="mb-6 flex flex-wrap items-center gap-3 focus:outline-none"
    >
      <Button
        variant="secondary"
        onClick={() => setOpen(true)}
        data-testid={hosting ? 'end-coop-session-btn' : 'host-coop-session-btn'}
      >
        {hosting ? 'End Session' : 'Host Co-op Session'}
      </Button>
      <p className="text-text-theme-secondary text-sm">
        {hosting
          ? 'Ending the session disconnects everyone. The campaign stays yours.'
          : 'Play this campaign with friends: they join with a room code.'}
      </p>
      {open && (
        <CoopSessionDialog
          hosting={hosting}
          matchId={getCoopMatchId(coopSession)}
          onClose={() => setOpen(false)}
          fallbackFocusRef={sectionRef}
        />
      )}
    </section>
  );
}

/** Confirms ending or starting the session, and says why when it fails. */
function CoopSessionDialog({
  hosting,
  matchId,
  onClose,
  fallbackFocusRef,
}: {
  readonly hosting: boolean;
  readonly matchId?: string;
  readonly onClose: () => void;
  readonly fallbackFocusRef: React.RefObject<HTMLElement | null>;
}): React.ReactElement {
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read on every render: a refused sign-in is dropped while this is open.
  const askPassword = !hosting || needsHostSignIn(matchId);
  const titleId = useId();
  const descriptionId = useId();
  const passwordId = useId();
  useDialogFocus({
    dialogRef,
    initialRef: askPassword ? passwordRef : confirmRef,
    fallbackRef: fallbackFocusRef,
    onCancel: onClose,
  });

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const password = passwordRef.current?.value ?? '';
    if (passwordRef.current) passwordRef.current.value = '';
    if (askPassword && !password) {
      setError('Enter your vault password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await (hosting ? endHostedCoopSession : hostOpenCampaign)(password);
      onClose();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Something went wrong.',
      );
      setBusy(false);
    }
  };

  const action = hosting ? 'end' : 'host';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-testid={`${action}-coop-session-dialog`}
        className="bg-surface-base border-border-theme max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-lg border p-6 shadow-xl"
      >
        <form onSubmit={(event) => void submit(event)}>
          <h3
            id={titleId}
            className="text-text-theme-primary mb-2 text-lg font-medium"
          >
            {hosting ? 'End Co-op Session?' : 'Host Co-op Session'}
          </h3>
          <p id={descriptionId} className="text-text-theme-secondary text-sm">
            {hosting
              ? 'Every player is disconnected and told the session has ended, and the room code stops working. Nothing in the campaign is lost: you can play on alone or host it again. Proposals still waiting for your answer are dropped.'
              : 'You stay the game master of this campaign. When the session is open, share the room code shown at the top of the campaign.'}
          </p>
          {askPassword && (
            <>
              <label
                htmlFor={passwordId}
                className="text-text-theme-secondary mt-4 mb-1 block text-sm"
              >
                Vault Password
              </label>
              <input
                id={passwordId}
                ref={passwordRef}
                type="password"
                autoComplete="current-password"
                disabled={busy}
                className="text-text-theme-primary border-border-theme bg-surface-deep w-full rounded border px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </>
          )}
          {error && (
            <p
              role="alert"
              className="mt-3 rounded border border-rose-700 bg-rose-900/30 px-3 py-2 text-sm text-rose-200"
            >
              {error}
            </p>
          )}
          <div className="mt-4 flex flex-wrap justify-end gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={busy}
              data-testid={`${action}-coop-session-cancel`}
            >
              {hosting ? 'Keep Session' : 'Cancel'}
            </Button>
            <Button
              ref={confirmRef}
              type="submit"
              variant={hosting ? 'danger' : 'primary'}
              disabled={busy}
              data-testid={`${action}-coop-session-confirm`}
            >
              {hosting
                ? busy
                  ? 'Ending...'
                  : 'End Session'
                : busy
                  ? 'Starting...'
                  : 'Host Session'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
