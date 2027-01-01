import { useRouter } from 'next/router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { JoinAsPanel } from '@/components/campaign/coop/JoinAsPanel';
import { Button, Dialog, Input, Notice } from '@/components/ui';
import {
  type CoopCredentialChoice,
  LocalSeatRequestError,
  readCoopCredentialChoice,
  rememberCoopCredential,
} from '@/lib/campaign/coop/localSeatCredentialStore';
import { parseRoomCode } from '@/lib/p2p/roomCodes';
import { signInToCoop } from '@/stores/campaign/coopSessionActions';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { useAsksPassword } from '@/stores/useIdentityStore';

import { CoopPreviewLimits } from './CoopPreviewLimits';
import { joinCoopCampaign, RoomCodeError } from './joinCoopCampaign';
import { isVaultIdentityRequired, VaultSetupLink } from './VaultSetupLink';

const PASSWORD_MISSING = 'Enter your password to join.';

/** What the guest has to change; without one, the message stands by itself. */
type RefusedField = 'code' | 'password' | 'player';

interface IJoinRefusal {
  readonly message: string;
  readonly field?: RefusedField;
  readonly needsIdentity?: boolean;
}

const fieldOfCode: Readonly<Record<string, RefusedField>> = {
  OPERATOR_DENIED: 'password',
  LOCAL_SEAT_DENIED: 'password',
  INVALID_CHOICE: 'player',
  IDENTITY_CHANGED: 'player',
};

function refusalOf(error: unknown): IJoinRefusal {
  const message = error instanceof Error ? error.message : 'Unknown error';
  if (error instanceof RoomCodeError) return { message, field: 'code' };
  if (message === PASSWORD_MISSING) return { message, field: 'password' };
  if (error instanceof LocalSeatRequestError)
    return {
      message,
      field: fieldOfCode[error.code],
      needsIdentity: isVaultIdentityRequired(error),
    };
  return { message };
}

/** Joins a co-op campaign by room code. Mounted while it is open, so it always
 * opens empty. A refusal stands at the field to correct, which gets the focus. */
export function JoinCoopDialog({
  onClose,
}: {
  readonly onClose: () => void;
}): React.ReactElement {
  const router = useRouter();
  const store = useCampaignStore();
  const [choice, setChoice] = useState<CoopCredentialChoice>('primary');
  const asksPassword = useAsksPassword() === true || choice !== 'primary';
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<IJoinRefusal | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const attempt = useRef<AbortController | null>(null);
  useEffect(() => () => attempt.current?.abort(), []);

  // After the dialog frame has put focus on its first control.
  useEffect(() => codeRef.current?.focus(), []);

  // The fields are off while joining, so this waits for the end of it. Every
  // attempt empties the password: with one asked for, that is what to retype.
  useEffect(() => {
    if (busy || !refusal || refusal.field === 'player') return;
    const field = refusal.field === 'code' ? codeRef : passwordRef;
    (field.current ?? submitRef.current)?.focus();
  }, [busy, refusal]);

  // Another player has another password, so what was refused is settled.
  const handleChoice = useCallback((next: CoopCredentialChoice) => {
    setChoice(next);
    setRefusal(null);
  }, []);

  const handleSubmit = async () => {
    const password = passwordRef.current?.value ?? '';
    if (passwordRef.current) passwordRef.current.value = '';
    const roomCode = parseRoomCode(code);
    if (!roomCode) {
      setRefusal({
        message:
          'Enter all 6 letters and numbers. Codes never use I, O, 0 or 1.',
        field: 'code',
      });
      return;
    }
    setBusy(true);
    setRefusal(null);
    const { signal } = (attempt.current = new AbortController());
    try {
      const joinAs = readCoopCredentialChoice();
      const auth = await signInToCoop(joinAs, password, PASSWORD_MISSING);
      const id = await joinCoopCampaign({
        store,
        roomCode,
        auth,
        signal,
        onSeated: (matchId) =>
          rememberCoopCredential(matchId, joinAs, auth.token.playerId),
      });
      // Somebody who left the page meanwhile stays where they went.
      if (signal.aborted) return;
      onClose();
      router.push(`/gameplay/campaigns/${id}`);
    } catch (e) {
      if (!signal.aborted) setRefusal(refusalOf(e));
    } finally {
      setBusy(false);
    }
  };

  const errorAt = (field: RefusedField) =>
    refusal?.field === field ? refusal.message : undefined;
  // A password can be refused that this window did not know to ask for.
  const standsAlone =
    refusal && (!refusal.field || (errorAt('password') && !asksPassword));

  return (
    <Dialog
      isOpen
      onClose={onClose}
      title="Join Co-op Campaign"
      preventClose={busy}
      className="w-full max-w-md"
      data-testid="join-coop-dialog"
      footer={
        <>
          {!code && (
            <p
              id="join-coop-missing"
              className="text-text-theme-secondary mr-auto text-sm"
            >
              Enter the room code.
            </p>
          )}
          <Button
            variant="ghost"
            onClick={onClose}
            data-testid="join-coop-cancel-btn"
            disabled={busy}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="join-coop-form"
            variant="primary"
            ref={submitRef}
            data-testid="join-coop-submit-btn"
            disabled={busy || !code}
            aria-describedby={code ? undefined : 'join-coop-missing'}
          >
            {busy ? 'Joining...' : 'Join'}
          </Button>
        </>
      }
    >
      <form
        id="join-coop-form"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        <p
          id="join-coop-room-code-hint"
          className="text-text-theme-secondary text-sm"
        >
          Type the host’s code for a campaign on this computer. For one on a
          friend’s computer, use Join a Friend at Home on the Multiplayer page.
        </p>
        <Input
          label="Room Code"
          id="join-coop-room-code"
          data-testid="join-coop-room-code-input"
          aria-describedby="join-coop-room-code-hint"
          variant="compact"
          type="text"
          ref={codeRef}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Example: KR4-P7M"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          disabled={busy}
          error={errorAt('code')}
          className="scroll-my-20 uppercase placeholder:normal-case"
        />
        {asksPassword && (
          <Input
            label="Password"
            description={
              <span className="text-sm">
                {choice === 'primary'
                  ? 'Your own from Settings, not the host’s.'
                  : 'The one set for this local seat.'}
              </span>
            }
            variant="compact"
            id="join-coop-password"
            data-testid="join-coop-password-input"
            type="password"
            ref={passwordRef}
            autoComplete="current-password"
            disabled={busy}
            error={errorAt('password')}
            className="scroll-my-20"
          />
        )}
      </form>
      {standsAlone && (
        <Notice data-testid="join-coop-error">
          {refusal.message}
          {refusal.needsIdentity && <VaultSetupLink />}
        </Notice>
      )}
      <JoinAsPanel onChoice={handleChoice} refusal={errorAt('player')} />
      <p className="text-text-theme-secondary text-sm">
        You can look at the campaign and propose changes. The host decides on
        each one.
      </p>
      <CoopPreviewLimits quiet />
    </Dialog>
  );
}
