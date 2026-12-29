import React from 'react';
/** Persistent lifecycle posture for the networked tactical match surface. */

import type {
  FinalizedTacticalPhase,
  ITacticalLifecyclePosture,
} from '@/lib/multiplayer/tacticalLifecycleState';

import { tacticalCommandAvailability } from '@/lib/multiplayer/tacticalCommandGate';
import { TURN_STAGE_NAMES } from '@/utils/gameplay/turnStageNames';

import { BattleAction } from '../gameplay/compactBattle/BattleWindow';

export interface TacticalLifecycleStateBannerProps {
  readonly posture: ITacticalLifecyclePosture;
  /** A live snapshot can outlast its connection. */
  readonly connected?: boolean;
  readonly finalizedPhase?: FinalizedTacticalPhase;
  readonly failure?: string;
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

function statusText({
  posture,
  connected,
  finalizedPhase,
  failure,
}: TacticalLifecycleStateBannerProps): string {
  if (failure && quietBattleStatus(posture)) return failure;
  if (posture.state === 'live' && connected) return 'Connected';
  if (posture.state === 'finalized' && finalizedPhase) {
    return `${TURN_STAGE_NAMES[finalizedPhase]} orders locked`;
  }
  return posture.message;
}

/**
 * The always-on posture strip: one compact line, plus a short reason when
 * the posture disables orders so a disabled control is never unexplained.
 */
export function TacticalLifecycleStateBanner(
  props: TacticalLifecycleStateBannerProps,
): React.ReactElement {
  const { posture, failure, onReconnect } = props;
  const description = statusText(props);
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
      className="min-w-0 flex-1 text-xs"
    >
      <span data-testid="tactical-lifecycle-message">{description}</span>
      {failure && failure !== description && <span> {failure}</span>}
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
    <>
      {message}
      {onReconnect && (
        <BattleAction icon="refresh" label="Reconnect" onClick={onReconnect} />
      )}
    </>
  );
}
