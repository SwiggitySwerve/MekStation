import React, { useId, useRef, useState } from 'react';

import { Button, Dialog, Input, Notice } from '@/components/ui';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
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
 * campaign, Host Co-op Session for a single-player one, nothing for a guest
 * or for anyone else who opens the host's record.
 */
export function CoopSessionControls({
  coopSession,
}: {
  readonly coopSession?: ICoopSession;
}): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const hostsSession = useHostsCoopSession(coopSession);
  if (coopSession && !hostsSession) return null;
  const hosting = coopSession !== undefined;

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label="Co-op session"
      data-testid="coop-session-controls"
      className={`flex flex-wrap items-center gap-3 focus:outline-none ${hosting ? 'mb-6' : 'mt-3'}`}
    >
      <Button
        variant={hosting ? 'danger' : 'secondary'}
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
  const confirmRef = useRef<HTMLButtonElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read on every render: a refused sign-in is dropped while this is open.
  const askPassword = !hosting || needsHostSignIn(matchId);
  const formId = useId();
  const descriptionId = useId();
  useDialogFocus(askPassword ? passwordRef : confirmRef, fallbackFocusRef);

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
    <Dialog
      isOpen
      onClose={onClose}
      title={hosting ? 'End Co-op Session?' : 'Host Co-op Session'}
      hideCloseButton
      className="w-full max-w-md"
      ariaDescribedBy={descriptionId}
      data-testid={`${action}-coop-session-dialog`}
      footer={
        <div className="flex flex-wrap justify-end gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={busy}
            data-testid={`${action}-coop-session-cancel`}
          >
            {hosting ? 'Keep Session' : 'Cancel'}
          </Button>
          <Button
            ref={confirmRef}
            type="submit"
            form={formId}
            variant={hosting ? 'danger-confirm' : 'primary'}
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
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)}>
        <p id={descriptionId} className="text-text-theme-secondary text-sm">
          {hosting
            ? 'Every player is disconnected and told the session has ended, and the room code stops working. Nothing in the campaign is lost: you can play on alone or host it again. Proposals still waiting for your answer are dropped.'
            : 'You stay the game master of this campaign. When the session is open, share the room code shown at the top of the campaign.'}
        </p>
        {askPassword && (
          <div className="mt-4">
            <Input
              label="Vault Password"
              ref={passwordRef}
              type="password"
              autoComplete="current-password"
              disabled={busy}
            />
          </div>
        )}
        <Notice className="mt-3">{error}</Notice>
      </form>
    </Dialog>
  );
}
