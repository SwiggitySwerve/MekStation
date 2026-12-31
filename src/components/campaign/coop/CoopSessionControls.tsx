import React, { useId, useRef, useState } from 'react';

import { Button, Dialog, Input, Notice } from '@/components/ui';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
import {
  endHostedCoopSession,
  hostOpenCampaign,
  needsHostSignIn,
  signInAsHost,
} from '@/stores/campaign/coopSessionActions';
import { useAsksPassword } from '@/stores/useIdentityStore';
import {
  getCoopMatchId,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

import { useDialogFocus } from './useDialogFocus';

type SessionAction = 'end' | 'host' | 'sign-in';

const reloadPage = (): void => window.location.reload();

/** What the dialog says and does for each action. */
const DIALOGS: Record<
  SessionAction,
  {
    readonly title: string;
    readonly text: string;
    readonly confirm: string;
    readonly busy: string;
    readonly cancel: string;
    readonly run: (password: string) => Promise<void>;
  }
> = {
  end: {
    title: 'End Co-op Session?',
    text: 'Every player is disconnected and told the session has ended, and the room code stops working. Nothing in the campaign is lost: you can play on alone or host it again. Proposals still waiting for your answer are dropped.',
    confirm: 'End Session',
    busy: 'Ending...',
    cancel: 'Keep Session',
    run: endHostedCoopSession,
  },
  host: {
    title: 'Host Co-op Session',
    text: 'You stay the game master of this campaign. When the session is open, let friends on other devices join under Home Network. The room code at the top of the campaign works on this computer.',
    confirm: 'Host Session',
    busy: 'Starting...',
    cancel: 'Cancel',
    run: hostOpenCampaign,
  },
  'sign-in': {
    title: 'Sign In as Host',
    text: 'The session is still open. Sign in to change the campaign and to answer the other players again.',
    confirm: 'Sign In',
    busy: 'Signing in...',
    cancel: 'Cancel',
    run: signInAsHost,
  },
};

/**
 * The dashboard's co-op switch: End Session for the host of a co-op
 * campaign, with Sign In while this window holds no sign-in for it, Host
 * Co-op Session for a single-player one, nothing for a guest or for anyone
 * else who opens the host's record.
 */
export function CoopSessionControls({
  coopSession,
  onSignedIn = reloadPage,
  compact = false,
}: {
  readonly coopSession?: ICoopSession;
  /** The dashboard row supplies the spacing and the solo invitation. */
  readonly compact?: boolean;
  /** Opens the campaign again with the new sign-in; injectable for tests. */
  readonly onSignedIn?: () => void;
}): React.ReactElement | null {
  const [action, setAction] = useState<SessionAction | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const hostsSession = useHostsCoopSession(coopSession);
  const asksPassword = useAsksPassword() === true;
  if (coopSession && !hostsSession) return null;
  const hosting = coopSession !== undefined;
  const inviteOnly = compact && !hosting;
  const layout = compact ? 'sm:justify-end' : hosting ? 'my-6' : 'mt-3';
  const matchId = getCoopMatchId(coopSession);
  const signedOut = hosting && needsHostSignIn(matchId);
  const explanation = !inviteOnly && (
    <p
      className={`text-text-theme-secondary text-sm ${compact ? 'max-sm:w-full' : ''}`}
    >
      {signedOut
        ? 'You are not signed in as the host here. Sign in to save changes and receive proposals.'
        : hosting
          ? 'Ending the session disconnects everyone. The campaign stays yours.'
          : 'Play this campaign with friends at home or at this computer.'}
    </p>
  );

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label="Co-op session"
      data-testid="coop-session-controls"
      className={`flex flex-wrap items-center gap-3 focus:outline-none ${layout}`}
    >
      {compact && explanation}
      {/* One group, so that neither button wraps to a line of its own. */}
      <div
        className={`flex flex-wrap items-center gap-2 ${inviteOnly ? 'w-full' : ''}`}
      >
        {signedOut && (
          <Button
            variant="primary"
            onClick={() => setAction('sign-in')}
            data-testid="sign-in-coop-session-btn"
          >
            Sign In as Host
          </Button>
        )}
        <Button
          fullWidth={inviteOnly}
          // Signing in is the next step then; ending still asks first.
          variant={signedOut ? 'ghost' : hosting ? 'danger' : 'secondary'}
          // Like Delete Campaign: no frame that outshines a calm save.
          className={
            compact && hosting && !signedOut
              ? 'border-transparent! px-0! hover:underline'
              : undefined
          }
          onClick={() => setAction(hosting ? 'end' : 'host')}
          data-testid={
            hosting ? 'end-coop-session-btn' : 'host-coop-session-btn'
          }
        >
          {hosting ? 'End Session' : 'Host Co-op Session'}
        </Button>
      </div>
      {!compact && explanation}
      {action && (
        <CoopSessionDialog
          action={action}
          matchId={matchId}
          asksPassword={asksPassword}
          onClose={() => setAction(null)}
          onDone={action === 'sign-in' ? onSignedIn : undefined}
          fallbackFocusRef={sectionRef}
        />
      )}
    </section>
  );
}

/** Confirms the action, asks for the password it needs, says why it failed. */
function CoopSessionDialog({
  action,
  matchId,
  asksPassword,
  onClose,
  onDone,
  fallbackFocusRef,
}: {
  readonly action: SessionAction;
  readonly matchId?: string;
  /** Whether the host's identity has a password. */
  readonly asksPassword: boolean;
  readonly onClose: () => void;
  readonly onDone?: () => void;
  readonly fallbackFocusRef: React.RefObject<HTMLElement | null>;
}): React.ReactElement {
  const dialog = DIALOGS[action];
  const confirmRef = useRef<HTMLButtonElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read on every render: a refused sign-in is dropped while this is open.
  const showsPassword =
    asksPassword && (action !== 'end' || needsHostSignIn(matchId));
  const formId = useId();
  const descriptionId = useId();
  useDialogFocus(showsPassword ? passwordRef : confirmRef, fallbackFocusRef);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const password = passwordRef.current?.value ?? '';
    if (passwordRef.current) passwordRef.current.value = '';
    setBusy(true);
    setError(null);
    try {
      await dialog.run(password);
      // The dialog stays over the page while it is opened again.
      if (onDone) onDone();
      else onClose();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Something went wrong.',
      );
      setBusy(false);
    }
  };

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title={dialog.title}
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
            {dialog.cancel}
          </Button>
          <Button
            ref={confirmRef}
            type="submit"
            form={formId}
            variant={action === 'end' ? 'danger-confirm' : 'primary'}
            disabled={busy}
            data-testid={`${action}-coop-session-confirm`}
          >
            {busy ? dialog.busy : dialog.confirm}
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)}>
        <p id={descriptionId} className="text-text-theme-secondary text-sm">
          {dialog.text}
        </p>
        {showsPassword && (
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
