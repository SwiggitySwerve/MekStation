import { useEffect, useRef, useState } from 'react';

import { Button, Disclosure, Select } from '@/components/ui';
import {
  type CoopCredentialChoice,
  forgetCoopCredential,
  type ILocalSeatPublic,
  isCoopCredentialChoice,
  listLocalSeats,
  readCoopCredentialChoice,
  seatIdFor,
  writeCoopCredentialChoice,
} from '@/lib/campaign/coop/localSeatCredentialStore';
import { useIdentitySelector } from '@/stores/useIdentityStore';

import { errorText, names } from './LocalSeatCredentialPanel';

const seatNames: Readonly<Record<string, string>> = {
  'local-seat-1': names.seat1,
  'local-seat-2': names.seat2,
};

const seatStatus: Record<ILocalSeatPublic['status'], string> = {
  active: 'ready',
  revoked: 'revoked',
  unprovisioned: 'not set up',
};

/**
 * Who joins, in one line that opens to change it. Next-join preference only;
 * opening or changing this control never mints. It opens by itself when the
 * saved choice cannot be used.
 */
export function JoinAsPanel({
  onChoice,
  refusal,
}: {
  /** Hears the choice, also the remembered one. */
  readonly onChoice?: (choice: CoopCredentialChoice) => void;
  /** Why the chosen player could not join. */
  readonly refusal?: string;
}): React.ReactElement {
  const deviceName = useIdentitySelector(
    (state) => state.publicIdentity?.displayName ?? state.suggestedName,
  );
  const [open, setOpen] = useState(false);
  const chooser = useRef<HTMLSelectElement>(null);
  const forgetButton = useRef<HTMLButtonElement>(null);
  const [choice, setChoice] = useState<CoopCredentialChoice | null>(null);
  const [seats, setSeats] = useState<ILocalSeatPublic[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const working = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    try {
      setChoice(readCoopCredentialChoice());
    } catch (error) {
      setMessage(errorText(error));
      setOpen(true);
    }
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (choice) onChoice?.(choice);
  }, [choice, onChoice]);

  useEffect(() => {
    if (!refusal) return;
    setMessage('');
    setOpen(true);
  }, [refusal]);

  // Only an open line can take the focus. Without a choice, forgetting it is
  // the way on.
  useEffect(() => {
    if (!refusal || !open) return;
    (chooser.current?.disabled ? forgetButton : chooser).current?.focus();
  }, [refusal, open]);

  async function refresh() {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage('');
    try {
      const snapshot = await listLocalSeats();
      if (!mounted.current) return;
      setSeats(snapshot);
      setLoaded(true);
    } catch (error) {
      if (mounted.current) setMessage(errorText(error));
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function choose(value: string) {
    if (working.current || !isCoopCredentialChoice(value)) return;
    try {
      writeCoopCredentialChoice(value);
      setChoice(value);
      setMessage(
        'Saved for your next join. Campaigns you already joined keep their player.',
      );
    } catch (error) {
      setMessage(errorText(error));
    }
  }

  const selectedSeat =
    choice === 'seat1' || choice === 'seat2'
      ? seats.find((seat) => seat.seatId === seatIdFor(choice))
      : undefined;
  const joinNames = { ...names, primary: 'This Device' };
  const joinsAs =
    choice && ((choice === 'primary' && deviceName) || joinNames[choice]);
  return (
    <section aria-label="Who Joins">
      <Disclosure
        open={open}
        onOpenChange={setOpen}
        title={
          <>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              Joining as{' '}
              <strong className="text-text-theme-primary">
                {joinsAs ?? 'Nobody Yet'}
              </strong>
            </span>
            <span className="ml-auto">Change</span>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <Select
            label="Join As"
            variant="compact"
            ref={chooser}
            value={choice ?? ''}
            disabled={busy || choice === null}
            onChange={(event) => choose(event.target.value)}
            placeholder={choice === null ? 'No usable choice' : undefined}
            options={Object.entries(joinNames).map(([value, label]) => ({
              value,
              label,
            }))}
            error={refusal}
          />
          <p
            role="status"
            aria-live="polite"
            className={message ? undefined : 'sr-only'}
          >
            {message}
          </p>
          {loaded && (
            <ul aria-label="Local Seats">
              {seats.map((seat) => (
                <li key={seat.seatId}>
                  {seatNames[seat.seatId] ?? seat.seatId}
                  {seat.label && ` (${seat.label})`}: {seatStatus[seat.status]}
                  {seat.lockedUntil ? ', locked for now' : ''}
                </li>
              ))}
            </ul>
          )}
          {selectedSeat && selectedSeat.status !== 'active' && (
            <p role="alert">
              This seat is not ready. Ask whoever runs this computer to set it
              up.
            </p>
          )}
          {/* Quiet, with their words on the left edge of the field. */}
          <div className="-ml-3 flex flex-wrap">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void refresh()}
            >
              {busy ? 'Checking Seats…' : 'Check Local Seats'}
            </Button>
            <Button
              variant="ghost"
              ref={forgetButton}
              disabled={busy}
              onClick={() => {
                if (working.current) return;
                try {
                  forgetCoopCredential();
                  setChoice('primary');
                  setMessage(
                    'Choice forgotten: this device joins. You stay signed in to campaigns you joined.',
                  );
                } catch (error) {
                  setMessage(errorText(error));
                }
              }}
            >
              Forget This Choice
            </Button>
          </div>
          <ul className="text-text-theme-secondary list-disc space-y-1 pl-4">
            <li>
              This browser remembers the choice, never a password. Give each
              player their own browser profile.
            </li>
            <li>
              A local seat is not private: whoever runs this computer can join
              as any seat, and so can others who share its user account.
            </li>
            <li>Choosing a seat gives you no role in the campaign.</li>
            <li>
              A seat that is set up again is a new player. The host has to let
              it in again.
            </li>
            <li>
              After a seat is revoked or set up again, its old password stops
              working, but a sign-in it already has works for up to one hour.
              Its old player stays in the campaign until the host removes them.
            </li>
            <li>
              Forgetting the choice signs you out of nothing. “Forget Choice and
              Match Sign-In” in the campaign does.
            </li>
          </ul>
        </div>
      </Disclosure>
    </section>
  );
}
