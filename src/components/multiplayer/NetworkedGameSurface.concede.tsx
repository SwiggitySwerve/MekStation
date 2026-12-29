import React from 'react';

import { useBattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import { RECONNECTING_MS } from '@/types/multiplayer/Protocol';

import {
  BattleAction,
  BattleMessage,
} from '../gameplay/compactBattle/BattleWindow';
import {
  CONCEDE_SIDE_WARNING,
  CONCEDE_VOTE_WARNING,
} from '../gameplay/concessionCopy';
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
      readonly proposalNumber: number;
      /** Whether this player has proposed it or agreed. */
      readonly agreed: boolean;
      /** Whether this player still has a say. */
      readonly answers: boolean;
      /** Names of the others who proposed it or agreed. */
      readonly by: readonly string[];
      /** Names of the others who have not answered. */
      readonly open: readonly string[];
      /** Pending voters still counted during their reconnection window. */
      readonly reconnecting?: readonly string[];
    };

interface IConcedeControlProps {
  readonly enabled: boolean;
  readonly describedBy?: string | undefined;
  /** The local reason or consequence shown beside the button in Match Details. */
  readonly explanation?: string | undefined;
  /** Session and seat the forfeit is sent for; a change closes the dialog. */
  readonly authorityKey: string;
  /** The side, by name, for a player who holds several. */
  readonly sideName?: string | undefined;
  /** The order only proposes to give up, or agrees to that. */
  readonly step?: 'propose' | 'agree' | undefined;
  readonly alternative?: React.ReactNode;
  readonly onConcede: () => void;
}

/** Keep the optional loss action separate from waiting and substitution. */
export function PauseConcession({
  children,
}: React.PropsWithChildren): React.ReactElement {
  const title = React.useId();
  return (
    <div
      role="group"
      aria-labelledby={title}
      className="border-edge-box flex w-full max-w-sm flex-wrap items-center justify-between gap-2 border-t"
    >
      <h3 id={title} className="text-text-theme-secondary text-sm font-normal">
        Match Options
      </h3>
      {children}
    </div>
  );
}

const STEP_LABELS = {
  propose: 'Propose to Concede',
  agree: 'Agree to Concede',
} as const;

/**
 * The board and the pause offer the same confirmation. The caller checks
 * authority and connection state. Only a proposal is guaranteed not to
 * concede immediately, since another vote can arrive before our answer.
 */
export function ConcedeControl({
  enabled,
  describedBy,
  explanation,
  authorityKey,
  sideName,
  step,
  alternative,
  onConcede,
}: IConcedeControlProps): React.ReactElement {
  const surface = useBattleSurface();
  const label = step
    ? STEP_LABELS[step]
    : sideName
      ? `Concede for ${sideName}`
      : 'Concede';
  const explanationId = React.useId();
  const proposal = step === 'propose';
  const control = (
    <ConfirmedOrder
      testId="concede-button"
      label={label}
      replaceInline
      alternative={alternative}
      enabled={enabled}
      describedBy={explanation ? explanationId : describedBy}
      authorityKey={authorityKey + ':' + (step ?? 'alone')}
      title={
        step
          ? `${label}?`
          : sideName
            ? `Concede for ${sideName}?`
            : 'Concede Match?'
      }
      body={
        proposal
          ? 'Only your side sees this proposal. If all teammates agree, your side loses.'
          : step === 'agree'
            ? CONCEDE_VOTE_WARNING
            : sideName
              ? `${sideName} loses and its units leave the battle. Your other sides are not affected. This cannot be undone.`
              : CONCEDE_SIDE_WARNING
      }
      harmless={proposal}
      endsBattle={!proposal}
      confirmLabel={
        proposal
          ? 'Send Proposal'
          : step === 'agree'
            ? 'Confirm Vote'
            : sideName
              ? label
              : 'Concede Match'
      }
      icon={step === 'agree' ? 'check' : 'concede'}
      onConfirm={() => {
        onConcede();
        if (proposal) surface?.dismissDetails?.();
      }}
    />
  );
  if (!explanation) return control;
  return (
    <div
      role="group"
      aria-label="Concession"
      className="flex min-w-0 basis-full flex-wrap items-center gap-2"
    >
      <p
        id={explanationId}
        className="text-text-theme-secondary flex-1 basis-44 text-sm"
      >
        {explanation}
      </p>
      {control}
    </div>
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
  const { agreed, answers, by, open, reconnecting = [] } = concession;
  const complete = agreed && open.length === 0;
  const names = list.format(agreed ? ['You', ...by] : by);
  const decline = (
    <BattleAction
      icon={agreed ? 'undo' : 'close'}
      label={agreed ? 'Take Back' : 'Decline'}
      disabled={!enabled}
      onClick={onDecline}
    />
  );
  const summary = (
    <div className="min-w-0 flex-1">
      <strong>Team Only</strong>
      {complete && (
        <p>
          {by.length === 0
            ? 'All teammates still here and fighting have agreed.'
            : 'No more votes are needed. Everyone still here and fighting has agreed.'}
        </p>
      )}
      {(!complete || by.length > 0) && (
        <p>
          {names} {agreed || by.length > 1 ? 'want' : 'wants'} to concede.
          {open.length === 1
            ? ` Waiting for ${open[0]}’s vote.`
            : open.length > 1 &&
              ` Waiting for votes from ${list.format(open)}.`}
        </p>
      )}
      {open.length > 0 && reconnecting.length > 0 && (
        <p>
          If {list.format(reconnecting)}{' '}
          {reconnecting.length === 1 ? 'stays' : 'stay'} offline for{' '}
          {RECONNECTING_MS / 1000} seconds,{' '}
          {reconnecting.length === 1 ? 'their vote is' : 'their votes are'} no
          longer needed.
        </p>
      )}
      {complete && (
        <p className="font-normal">Your side loses if you confirm.</p>
      )}
    </div>
  );
  // The question replaces the invitation. Keep any reconnection deadline
  // in view since it can change whose votes are still needed.
  const replaceInvitation = answers && !agreed && !reconnecting.length;
  return (
    <BattleMessage
      priority="blocked"
      data-testid="concession-notice"
      className="flex-wrap"
    >
      {!replaceInvitation && summary}
      {answers &&
        (agreed && open.length > 0 ? (
          decline
        ) : (
          <ConcedeControl
            alternative={
              <>
                {replaceInvitation && summary}
                {decline}
              </>
            }
            step={agreed ? undefined : 'agree'}
            enabled={enabled}
            authorityKey={authorityKey}
            onConcede={onConcede}
          />
        ))}
    </BattleMessage>
  );
}
