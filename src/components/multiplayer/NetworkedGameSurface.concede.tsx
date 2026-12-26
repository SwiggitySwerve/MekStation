import React from 'react';

import { Button, Notice } from '@/components/ui';

import { ConfirmedOrder } from './NetworkedConfirmedOrder';

/**
 * How a player gives up for their side. Teammates who are here and still
 * fight have to agree: one of them proposes it, the others answer.
 */
export type IConcession =
  | { readonly kind: 'alone' }
  | { readonly kind: 'propose' }
  | {
      readonly kind: 'open';
      /** Whether this player has proposed it or agreed. */
      readonly agreed: boolean;
      /** Whether this player still has a say. */
      readonly answers: boolean;
      /** Names of the others who proposed it or agreed. */
      readonly by: readonly string[];
      /** Names of the others who have not answered. */
      readonly open: readonly string[];
    };

interface IConcedeControlProps {
  readonly enabled: boolean;
  readonly describedBy?: string | undefined;
  /** Session and seat the forfeit is sent for; a change closes the dialog. */
  readonly authorityKey: string;
  /** The side, by name, for a player who holds several. */
  readonly sideName?: string | undefined;
  /** The order only proposes to give up, or agrees to that. */
  readonly step?: 'propose' | 'agree' | undefined;
  readonly onConcede: () => void;
}

const STEP_LABELS = {
  propose: 'Propose to Concede',
  agree: 'Agree to Concede',
} as const;

/**
 * The concede control is mounted in every phase regardless of turn
 * ownership, except for a mission player who is not the host. It is gated
 * by `paused` (D6) so a concede cannot race a reconnect, and by the
 * lifecycle gate (19.2): a forfeit is an engine-mutating command like
 * any other, and the server refuses it while history is rebuilding.
 * Leaving it live would offer the player the one irreversible action on
 * a board the client already knows is not the server's. The tap only
 * opens a confirmation; the forfeit is sent once, from its confirm button.
 */
export function ConcedeControl({
  enabled,
  describedBy,
  authorityKey,
  sideName,
  step,
  onConcede,
}: IConcedeControlProps): React.ReactElement {
  const label = step
    ? STEP_LABELS[step]
    : sideName
      ? `Concede for ${sideName}`
      : 'Concede';
  return (
    <ConfirmedOrder
      testId="concede-button"
      label={label}
      enabled={enabled}
      describedBy={describedBy}
      authorityKey={authorityKey + ':' + (step ?? 'alone')}
      title={
        step
          ? `${label}?`
          : sideName
            ? `Concede for ${sideName}?`
            : 'Concede Match?'
      }
      body={
        step === 'propose'
          ? 'Your teammates have to agree. Once they do, the battle ends as a loss for every unit on your side. The other side does not see the proposal.'
          : sideName
            ? `${sideName} loses and its units leave the battle. Your other sides are not affected. This cannot be undone.`
            : 'Your forces withdraw and the battle ends as a loss for every unit on your side. This cannot be undone.'
      }
      harmless={step === 'propose'}
      confirmLabel={step || sideName ? label : 'Concede Match'}
      triggerClassName={
        enabled
          ? 'min-h-11 rounded border border-rose-700 px-3 py-1.5 text-sm font-medium text-rose-300 hover:bg-rose-900/30'
          : 'border-border-theme text-text-theme-muted min-h-11 cursor-not-allowed rounded border px-3 py-1.5 text-sm font-medium'
      }
      onConfirm={onConcede}
    />
  );
}

const list = new Intl.ListFormat('en', { type: 'conjunction' });

/** The open proposal to give up, for the players of that side alone. */
export function ConcessionNotice({
  concession,
  enabled,
  authorityKey,
  onConcede,
  onDecline,
}: Pick<IConcedeControlProps, 'enabled' | 'authorityKey' | 'onConcede'> & {
  readonly concession: IConcession;
  readonly onDecline: () => void;
}): React.ReactElement | null {
  if (concession.kind !== 'open') return null;
  const { agreed, answers, by, open } = concession;
  const names = list.format(agreed ? ['You', ...by] : by);
  return (
    <div className="bg-tactical-surface rounded-lg text-left">
      <Notice
        tone="warning"
        action={
          answers && (
            <div className="flex flex-wrap gap-2">
              {(!agreed || open.length === 0) && (
                <ConcedeControl
                  step={agreed ? undefined : 'agree'}
                  enabled={enabled}
                  authorityKey={authorityKey}
                  onConcede={onConcede}
                />
              )}
              <Button
                type="button"
                variant="secondary"
                disabled={!enabled}
                onClick={onDecline}
              >
                {agreed ? 'Take Back' : 'Decline'}
              </Button>
            </div>
          )
        }
      >
        {names} {agreed || by.length > 1 ? 'want' : 'wants'} to concede.
        {open.length > 0 && ` Waiting for ${list.format(open)}.`}
        {agreed && open.length === 0 && ' Confirm to end the battle.'}
      </Notice>
    </div>
  );
}
