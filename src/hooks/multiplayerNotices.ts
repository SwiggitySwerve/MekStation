/** What a player is told when the server's stream or the host changes. */

import type { Dispatch, SetStateAction } from 'react';

import type { IStreamReplaced } from '@/lib/multiplayer/client';
import type { ILastOrder } from '@/lib/multiplayer/lastOrder';

import { wentBackSentence } from '@/components/gameplay/battleLog/rewindLogRow';
import { orderName } from '@/lib/multiplayer/lastOrder';

import type { IMultiplayerError } from './useMultiplayerSession';

/**
 * Local-only discriminator for the non-fatal intent notice channel. The
 * server never sends it: a server `Error` frame leaves `kind` unset and
 * is always a refusal; only the client's own handling (a rewind, a host
 * change) marks an informational notice.
 */
export enum IntentNoticeKind {
  Rejection = 'rejection',
  PendingOrdersCleared = 'pending-orders-cleared',
  /** The game master went back to an earlier point of the battle. */
  WentBack = 'went-back',
  /** Another player, or this one, took over as host. */
  HostChanged = 'host-changed',
  /** What became of the last order, once this page or its line was lost. */
  LastOrderAccepted = 'last-order-accepted',
  LastOrderMissed = 'last-order-missed',
  LastOrderUndone = 'last-order-undone',
}

const LAST_ORDER_KINDS = {
  accepted: IntentNoticeKind.LastOrderAccepted,
  missed: IntentNoticeKind.LastOrderMissed,
  undone: IntentNoticeKind.LastOrderUndone,
} as const;

/** What the client says of the last order, for the player's notice. */
export function lastOrderNotice({
  order,
  answer,
}: ILastOrder): IMultiplayerError | null {
  const name = orderName(order.intent);
  if (!answer || !name) return null;
  if (answer.result !== 'refused')
    return { kind: LAST_ORDER_KINDS[answer.result], order: name };
  const { code, reason } = answer;
  return { code, reason, order: name };
}

/** Shown when another stream dropped orders still awaiting an answer. */
export const PENDING_ORDERS_CLEARED_NOTICE =
  'Orders the server had not answered yet were dropped. Check the turn before you give them again.';

/**
 * A replace-stream replay voids every event the mirror was built from; the
 * replayed events that follow replace it. A player is told when the game
 * master went back, and when orders nobody had answered yet were dropped.
 */
export function createStreamReplacedHandler(context: {
  readonly mirrorReplacement: { pending: boolean };
  readonly setIntentError: Dispatch<SetStateAction<IMultiplayerError | null>>;
}): (payload: unknown) => void {
  return (payload) => {
    context.mirrorReplacement.pending = true;
    const { clearedPendingIntentCount: cleared, wentBackTo } =
      payload as IStreamReplaced;
    if (cleared === 0 && !wentBackTo) return;
    context.setIntentError({
      kind: wentBackTo
        ? IntentNoticeKind.WentBack
        : IntentNoticeKind.PendingOrdersCleared,
      reason: [
        wentBackTo && wentBackSentence(wentBackTo),
        cleared > 0 && PENDING_ORDERS_CLEARED_NOTICE,
      ]
        .filter(Boolean)
        .join(' '),
    });
  };
}
