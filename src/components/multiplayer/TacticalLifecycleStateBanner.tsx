/** Persistent lifecycle posture for the networked tactical match surface. */

import React from 'react';

import type { ITacticalLifecyclePosture } from '@/lib/multiplayer/tacticalLifecycleState';

import { Button } from '@/components/ui';
import { LIFECYCLE_TONE } from '@/lib/lifecycle/lifecycleState';
import { tacticalCommandAvailability } from '@/lib/multiplayer/tacticalCommandGate';

export interface TacticalLifecycleStateBannerProps {
  readonly posture: ITacticalLifecyclePosture;
  /** Offers a button to reconnect now, beside the message. */
  readonly onReconnect?: (() => void) | null;
}

/** A pending or sealed order still needs a visible acknowledgement even
 * when editing is enabled. Routine status can stay in the menu. */
export function quietBattleStatus(posture: ITacticalLifecyclePosture): boolean {
  return (
    posture.commandsEnabled &&
    (posture.state === 'live' || posture.state === 'finalized')
  );
}

/** Digit-free on purpose: the banner never speaks a distance or count. */
export const COMMANDS_PAUSED_HINT = 'Orders are paused until this clears.';

/**
 * The always-on posture strip: one compact line, plus a short reason when
 * the posture disables orders so a disabled control is never unexplained.
 */
export function TacticalLifecycleStateBanner({
  posture,
  onReconnect,
}: TacticalLifecycleStateBannerProps): React.ReactElement {
  const message = (
    <p
      data-testid="tactical-lifecycle-state"
      data-state={posture.state}
      data-commands-enabled={String(posture.commandsEnabled)}
      // A state change without a live region is invisible to a screen reader.
      role="status"
      // Polite, never assertive, INCLUDING for `blocked`. Assertive interrupts
      // the current sentence; blocked controls are also discoverable by trying.
      aria-live="polite"
      // Read the whole sentence rather than only the changed fragment.
      aria-atomic="true"
      className={`rounded border px-2 py-1 text-xs ${LIFECYCLE_TONE[posture.state] ?? LIFECYCLE_TONE.behind}`}
    >
      <span data-testid="tactical-lifecycle-message">{posture.message}</span>
      {!tacticalCommandAvailability(posture).available && (
        <span
          data-testid="tactical-lifecycle-commands-paused"
          className="ml-1 opacity-80"
        >
          {COMMANDS_PAUSED_HINT}
        </span>
      )}
    </p>
  );
  return (
    // On a phone the button goes below the text.
    <div className="bg-surface-deep flex flex-col gap-2 rounded sm:flex-row sm:items-center sm:*:first:min-w-0 sm:*:first:flex-1">
      {message}
      {onReconnect && (
        <Button
          variant="secondary"
          size="sm"
          className="max-sm:self-start"
          onClick={onReconnect}
        >
          Reconnect
        </Button>
      )}
    </div>
  );
}
