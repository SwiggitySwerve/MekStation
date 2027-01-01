import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { Button, Input } from '@/components/ui';
import { getActiveCampaignSyncTransport } from '@/lib/campaign/coop/campaignSyncTransport';
import {
  forgetCoopCredential,
  LocalSeatRequestError,
  readCoopCredentialStatus,
  replaceCoopCredential,
  RENEWAL_WINDOW_MS,
  type CoopCredentialChoice,
} from '@/lib/campaign/coop/localSeatCredentialStore';
import { signInPasswordLimit } from '@/services/vault/identityLimits';
import { signInToCoop } from '@/stores/campaign/coopSessionActions';
import { useAsksPassword } from '@/stores/useIdentityStore';

export const names: Record<CoopCredentialChoice, string> = {
  primary: 'Primary vault identity',
  seat1: 'Local Seat 1',
  seat2: 'Local Seat 2',
};

export function errorText(error: unknown): string {
  return error instanceof LocalSeatRequestError
    ? error.message
    : 'Unable to complete this action. Retry explicitly when ready.';
}

function CredentialDisclosure(): React.ReactElement {
  return (
    <p className="text-text-theme-secondary mt-2 text-sm">
      Choosing a credential grants no campaign role. The computer operator can
      impersonate any local seat; these seats do not isolate users sharing an
      operating-system account. Re-provisioning creates a new player identity
      requiring GM readmission. Revocation or re-provisioning stops the next
      mint or renewal; old bearers still work until their original expiry (local
      seats: at most one hour), including existing sockets. Old campaign
      membership remains until removed by the GM.
    </p>
  );
}

/** The password of the joined credential; nothing when it has none. */
function CredentialPassword({
  choice,
  ...field
}: {
  readonly choice: CoopCredentialChoice;
} & React.ComponentProps<typeof Input>): React.ReactElement | null {
  const asksPassword = useAsksPassword(choice === 'primary');
  if (choice === 'primary' && asksPassword !== true) return null;
  return (
    <div className="max-w-xs">
      <Input
        {...field}
        label={`Password for ${names[choice]}`}
        variant="compact"
        type="password"
        autoComplete="current-password"
        required
        maxLength={signInPasswordLimit(choice === 'primary')}
      />
    </div>
  );
}

/** Mount with session.matchId ?? session.hostMatchId, for host and guest. */
export function CoopCredentialRenewal({
  matchId,
  reloadPage = () => window.location.reload(),
  navigatePage = (href: string) => window.location.assign(href),
}: {
  matchId?: string;
  reloadPage?: () => void;
  navigatePage?: (href: string) => void;
}): React.ReactElement | null {
  const id = useId();
  const password = useRef<HTMLInputElement>(null);
  const working = useRef(false);
  const lifetime = useRef(0);
  const invalidate = useCallback(() => {
    lifetime.current += 1;
  }, []);
  const clearPassword = useCallback(() => {
    if (password.current) password.current.value = '';
  }, []);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const [status, setStatus] = useState<ReturnType<
    typeof readCoopCredentialStatus
  > | null>(null);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    setStatus(null);
    setProblem('');
    setMessage('');
    const refresh = () => {
      if (!matchId) return;
      try {
        setStatus(readCoopCredentialStatus(matchId));
        setProblem('');
      } catch (error) {
        setStatus(null);
        setProblem(
          error instanceof LocalSeatRequestError &&
            error.code === 'BINDING_REQUIRED'
            ? ''
            : errorText(error),
        );
      }
      setNow(Date.now());
    };
    refresh();
    const timer = window.setInterval(refresh, 1000);
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      invalidate();
      window.clearInterval(timer);
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
      clearPassword();
    };
  }, [matchId, invalidate, clearPassword]);

  async function renew() {
    let secret = password.current?.value ?? '';
    clearPassword();
    if (working.current || !matchId) return;
    working.current = true;
    setBusy(true);
    setMessage('');
    const generation = lifetime.current;
    try {
      const binding = readCoopCredentialStatus(matchId);
      const pending = signInToCoop(
        binding.choice,
        secret,
        'Enter the password for the joined credential.',
      );
      secret = '';
      const minted = await pending;
      if (lifetime.current !== generation) return;
      replaceCoopCredential(binding, minted);
      // The existing transport captures its bearer; never leave it active
      // after updating storage and claim it adopted the replacement.
      getActiveCampaignSyncTransport(matchId)?.close();
      reloadPage();
      setMessage(
        'Sign-in saved. Reload this page before continuing if it did not reload automatically.',
      );
    } catch (error) {
      if (lifetime.current === generation) setMessage(errorText(error));
    } finally {
      secret = '';
      working.current = false;
      setBusy(false);
      if (lifetime.current === generation) clearPassword();
    }
  }

  function forget() {
    if (working.current || !matchId) return;
    working.current = true;
    setBusy(true);
    clearPassword();
    try {
      getActiveCampaignSyncTransport(matchId)?.close();
      forgetCoopCredential(matchId);
      navigatePage('/gameplay/campaigns');
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  if (
    !matchId ||
    (!problem &&
      (!status || (status.expiresAt - now > RENEWAL_WINDOW_MS && !message)))
  )
    return null;
  const expired = status !== null && status.expiresAt <= now;
  return (
    <section
      aria-label="Co-op sign-in renewal and recovery"
      className="rounded-control mb-4 border border-amber-600 bg-amber-950/40 px-4 py-3 text-sm text-amber-100"
    >
      <p role="status" aria-live="polite">
        {problem ||
          (expired
            ? 'Your co-op sign-in expired. Sign in again to recover.'
            : 'Your co-op sign-in expires within four minutes. Renew before continuing.')}
      </p>
      {status && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void renew();
          }}
        >
          <p className="mt-2">Joined as {names[status.choice]}</p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <CredentialPassword
              choice={status.choice}
              ref={password}
              disabled={busy}
              aria-describedby={`${id}-policy`}
            />
            <Button type="submit" variant="primary" disabled={busy}>
              {busy
                ? 'Renewing…'
                : expired
                  ? 'Recover and Reload'
                  : 'Renew and Reload'}
            </Button>
          </div>
        </form>
      )}
      <p id={`${id}-policy`} className="mt-2">
        Renewal requires an explicit submit and the credential used to join;
        changing the next-join choice does not change it. Nothing mints or
        retries automatically. A successful renewal closes this match’s current
        transport and reloads to reconnect with the saved bearer. Finish pending
        actions first: reload may discard unsent work. This does not promise
        uninterrupted transport or renew other matches. If this seat was
        re-provisioned, forget this sign-in, choose the seat at co-op entry and
        reclaim with its new password; the GM must admit its new player
        identity. A replacement player is refused here.
      </p>
      <Button className="mt-2" disabled={busy} onClick={forget}>
        Forget Choice and Match Sign-In; Return to Co-op Entry
      </Button>
      <p className="mt-2">
        Forgetting removes this profile’s choice, this match’s public binding
        and saved bearer; it does not revoke server credentials or remove
        membership.
      </p>
      <CredentialDisclosure />
      <p role="alert" className="mt-2">
        {message}
      </p>
    </section>
  );
}
