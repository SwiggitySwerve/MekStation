import React, { useId, useRef, useState } from 'react';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge, Button, Checkbox, Input, Select } from '@/components/ui';
import {
  listLocalSeats,
  LocalSeatRequestError,
  writeLocalSeat,
  type ILocalSeatPublic,
  type LocalSeatId,
} from '@/lib/campaign/coop/localSeatCredentialStore';
import { ensureNoPassword, useAsksPassword } from '@/stores/useIdentityStore';

const PASSWORDS_NEEDED =
  'Enter the primary vault password and, to provision, a new seat password.';

const SEAT_NAME: Readonly<Record<LocalSeatId, string>> = {
  'local-seat-1': 'Local Seat 1',
  'local-seat-2': 'Local Seat 2',
};

const SEAT_STATUS = {
  unprovisioned: { label: 'Not Set Up', variant: 'muted' },
  active: { label: 'Active', variant: 'success' },
  revoked: { label: 'Revoked', variant: 'red' },
} as const;

/** Unknown outcomes (network/5xx) and stale or absent seats need fresh state first. */
function needsRefresh(error: LocalSeatRequestError): boolean {
  if (error.status === 0 || error.status >= 500) return true;
  return (
    error.status === 409 &&
    ['GENERATION_CONFLICT', 'OPERATION_MISMATCH', 'NOT_REVOCABLE'].includes(
      error.code,
    )
  );
}

export function LocalSeatOperatorPanel(): React.ReactElement {
  const revokeReasonId = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [ready, setReady] = useState(false);
  const [seats, setSeats] = useState<ILocalSeatPublic[]>([]);
  const [seatId, setSeatId] = useState<LocalSeatId>('local-seat-1');
  const [expectedGeneration, setExpectedGeneration] = useState(0);
  const [label, setLabel] = useState('');
  const [message, setMessage] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const reprovision =
    seats.find((seat) => seat.seatId === seatId)?.status === 'active';
  const asksPassword = useAsksPassword() === true;
  const primary = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const work = (value: boolean) => {
    working.current = value;
    setBusy(value);
  };
  const select = (seat: ILocalSeatPublic) => {
    setSeatId(seat.seatId);
    setExpectedGeneration(seat.generation);
    setLabel(seat.label ?? '');
    setConfirmed(false);
    if (primary.current) primary.current.value = '';
    if (password.current) password.current.value = '';
  };
  async function refresh(prefix = '') {
    setReady(false);
    try {
      const snapshot = await listLocalSeats();
      setSeats(snapshot);
      const selected = snapshot.find((seat) => seat.seatId === seatId);
      if (!selected) throw new Error('Missing seat');
      select(selected);
      setReady(true);
      setMessage(prefix);
    } catch (error) {
      const detail =
        error instanceof LocalSeatRequestError
          ? error.message
          : 'Unable to load local seats.';
      setMessage(
        `${prefix} ${detail} Retry refresh before making changes.`.trim(),
      );
    }
  }
  async function load() {
    if (working.current) return;
    work(true);
    setOpen(true);
    await refresh();
    work(false);
  }
  async function submit(action: 'provision' | 'revoke') {
    if (working.current || !ready) return;
    const typed = primary.current?.value ?? '';
    const seatPassword = password.current?.value ?? '';
    if (primary.current) primary.current.value = '';
    if (password.current) password.current.value = '';
    if (action === 'provision' && reprovision && !confirmed) {
      setMessage('Confirm the new identity before re-provisioning this seat.');
      return;
    }
    if (asksPassword && (!typed || (action === 'provision' && !seatPassword))) {
      setMessage(PASSWORDS_NEEDED);
      return;
    }
    if (
      action === 'provision' &&
      (!label.trim() || label.trim().length > 64 || seatPassword.length < 8)
    ) {
      setMessage(
        'Provisioning needs a seat label (1-64 characters) and a new seat password of at least 8 characters.',
      );
      return;
    }
    work(true);
    setMessage('');
    setConfirmed(false);
    try {
      const operatorPassword =
        typed || (await ensureNoPassword(PASSWORDS_NEEDED));
      const base = { seatId, expectedGeneration, operatorPassword };
      const result = await writeLocalSeat(
        action === 'provision'
          ? { ...base, action, password: seatPassword, label }
          : { ...base, action },
      );
      setSeats(result.seats);
      setExpectedGeneration(result.generation);
      setMessage(`Local seat ${action} completed.`);
    } catch (error) {
      const detail =
        error instanceof LocalSeatRequestError
          ? error.message
          : 'Unable to update local seat.';
      setMessage(detail);
      if (error instanceof LocalSeatRequestError && needsRefresh(error)) {
        await refresh(detail);
      }
    } finally {
      work(false);
    }
  }
  return (
    <CampaignPanel
      title="Other Players on This Computer"
      level={3}
      className="mt-4 text-sm"
    >
      <Button
        className="w-full sm:max-w-80"
        disabled={busy}
        aria-expanded={open}
        onClick={() => {
          if (open) setOpen(false);
          else void load();
        }}
      >
        Manage Local Seats
      </Button>
      {open && (
        <div className="mt-3 space-y-3">
          <p>
            The operator can impersonate either local seat. Shared OS access is
            not isolated.
          </p>
          <p>
            Re-provisioning creates a new player identity and requires GM
            readmission.
          </p>
          <p>
            Revocation applies only to the next token mint or renewal. An
            existing bearer remains effective until expiry. The prior principal
            remains a campaign member until explicitly removed.
          </p>
          <ul aria-label="Local Seat States" className="space-y-2">
            {seats.map((seat) => (
              <CampaignRow
                key={seat.seatId}
                title={SEAT_NAME[seat.seatId]}
                facts={
                  <>
                    {seat.label && <span>{seat.label}</span>}
                    {seat.lockedUntil && (
                      <CampaignFact icon="lock" word="Locked Until">
                        <time dateTime={seat.lockedUntil}>
                          {new Date(seat.lockedUntil).toLocaleString()}
                        </time>
                      </CampaignFact>
                    )}
                  </>
                }
                actions={
                  <Badge variant={SEAT_STATUS[seat.status].variant}>
                    {SEAT_STATUS[seat.status].label}
                  </Badge>
                }
              />
            ))}
          </ul>
          {message && <p role="alert">{message}</p>}
          <Button disabled={busy} onClick={() => void load()}>
            Retry Refresh
          </Button>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit('provision');
            }}
          >
            <fieldset disabled={busy || !ready} className="space-y-3">
              <legend>Local Seat Credentials</legend>
              <Select
                label="Local Seat"
                variant="compact"
                value={seatId}
                options={seats.map((seat) => ({
                  value: seat.seatId,
                  label: SEAT_NAME[seat.seatId],
                }))}
                onChange={(event) => {
                  const selected = seats.find(
                    (seat) => seat.seatId === event.target.value,
                  );
                  if (selected) select(selected);
                }}
              />
              <Input
                label="Seat Label"
                variant="compact"
                value={label}
                required
                maxLength={64}
                onChange={(event) => setLabel(event.target.value)}
              />
              {asksPassword && (
                <Input
                  label="Primary Vault Password"
                  variant="compact"
                  ref={primary}
                  type="password"
                  autoComplete="current-password"
                />
              )}
              <Input
                label="New Seat Password"
                variant="compact"
                ref={password}
                type="password"
                autoComplete="new-password"
                minLength={8}
              />
              {reprovision && (
                <Checkbox
                  label="Re-provisioning gives this seat a new identity. The GM must admit it again and the old player stays a member until removed."
                  checked={confirmed}
                  onChange={setConfirmed}
                />
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit">
                  {reprovision
                    ? 'Re-provision Seat (New Identity)'
                    : 'Provision Seat'}
                </Button>
                <Button
                  variant="danger"
                  disabled={!reprovision}
                  aria-describedby={reprovision ? undefined : revokeReasonId}
                  onClick={() => void submit('revoke')}
                >
                  Revoke Seat
                </Button>
              </div>
              {!reprovision && (
                <p id={revokeReasonId} className="text-text-theme-secondary">
                  Only an active seat can be revoked.
                </p>
              )}
            </fieldset>
          </form>
        </div>
      )}
    </CampaignPanel>
  );
}
