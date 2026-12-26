import React from 'react';

import { useBattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import { Button, buttonClasses, Notice } from '@/components/ui';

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
        step === 'propose'
          ? 'Only your side sees this proposal. If all teammates agree, your side loses.'
          : step === 'agree'
            ? 'If yours is the last vote needed, your side loses immediately. Otherwise, the proposal stays open.'
            : sideName
              ? `${sideName} loses and its units leave the battle. Your other sides are not affected. This cannot be undone.`
              : 'Your side loses and all its units withdraw. This cannot be undone.'
      }
      harmless={step === 'propose'}
      confirmLabel={
        step === 'propose'
          ? 'Send Proposal'
          : step || sideName
            ? label
            : 'Concede Match'
      }
      triggerClassName={
        step === 'propose'
          ? buttonClasses('secondary')
          : `${buttonClasses('danger')} enabled:not-hover:bg-tactical-surface`
      }
      onConfirm={() => {
        onConcede();
        if (step === 'propose') surface?.dismissDetails?.();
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
  const { agreed, answers, by, open } = concession;
  const names = list.format(agreed ? ['You', ...by] : by);
  const decline = (
    <Button
      type="button"
      variant="secondary"
      disabled={!enabled}
      onClick={onDecline}
    >
      {agreed ? 'Take Back' : 'Decline'}
    </Button>
  );
  return (
    <div className="bg-tactical-surface max-w-lg rounded-lg text-left">
      <Notice
        tone="warning"
        title="Team Only"
        data-testid="concession-notice"
        className="text-balance"
        action={
          answers && (
            <div className="flex min-w-0 flex-wrap justify-end gap-2">
              {agreed && open.length > 0 ? (
                decline
              ) : (
                <ConcedeControl
                  alternative={decline}
                  step={agreed ? undefined : 'agree'}
                  enabled={enabled}
                  authorityKey={authorityKey}
                  onConcede={onConcede}
                />
              )}
            </div>
          )
        }
      >
        {names} {agreed || by.length > 1 ? 'want' : 'wants'} to concede.
        {open.length > 0 && ` Waiting for ${list.format(open)}.`}
        {agreed &&
          open.length === 0 &&
          ' Only teammates still here and fighting need to agree. No more votes are needed. If you concede now, your side loses.'}
      </Notice>
    </div>
  );
}
