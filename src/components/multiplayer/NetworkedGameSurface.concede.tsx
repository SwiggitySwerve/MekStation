import React from 'react';

import { buttonClasses } from '@/components/ui/Button';

import { ConfirmedOrder } from './NetworkedConfirmedOrder';

interface IConcedeControlProps {
  readonly enabled: boolean;
  readonly describedBy?: string | undefined;
  /** The local reason or consequence shown beside the button in Match Details. */
  readonly explanation?: string | undefined;
  /** Session and seat the forfeit is sent for; a change closes the dialog. */
  readonly authorityKey: string;
  /** The side, by name, for a player who holds several. */
  readonly sideName?: string | undefined;
  readonly onConcede: () => void;
}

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
  explanation,
  authorityKey,
  sideName,
  onConcede,
}: IConcedeControlProps): React.ReactElement {
  const explanationId = React.useId();
  const control = (
    <ConfirmedOrder
      testId="concede-button"
      label={sideName ? `Concede for ${sideName}` : 'Concede'}
      enabled={enabled}
      describedBy={explanation ? explanationId : describedBy}
      authorityKey={authorityKey}
      title={sideName ? `Concede for ${sideName}?` : 'Concede Match?'}
      body={
        sideName
          ? `${sideName} loses and its units leave the battle. Your other sides are not affected. This cannot be undone.`
          : 'Your forces withdraw and the battle ends as a loss for every unit on your side. This cannot be undone.'
      }
      confirmLabel={sideName ? `Concede for ${sideName}` : 'Concede Match'}
      triggerClassName={
        explanation
          ? buttonClasses('danger')
          : enabled
            ? 'min-h-11 rounded-md border border-rose-700 px-3 py-1.5 text-sm font-medium text-rose-300 hover:bg-rose-900/30'
            : 'border-border-theme text-text-theme-muted min-h-11 cursor-not-allowed rounded-md border px-3 py-1.5 text-sm font-medium'
      }
      onConfirm={onConcede}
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
