/** What a player is told when the server's stream or the host changes. */

import type { Dispatch, SetStateAction } from 'react';

import type { IStreamReplaced } from '@/lib/multiplayer/client';
import type { ILastOrder } from '@/lib/multiplayer/lastOrder';

import { wentBackSentence } from '@/components/gameplay/battleLog/rewindLogRow';
import { orderName } from '@/lib/multiplayer/lastOrder';
import { isPrivateVote } from '@/lib/multiplayer/privateVote';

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
  LastOrderUnconfirmed = 'last-order-unconfirmed',
  LastOrderAccepted = 'last-order-accepted',
  LastOrderMissed = 'last-order-missed',
  LastOrderUndone = 'last-order-undone',
}

const LAST_ORDER_KINDS = {
  unconfirmed: IntentNoticeKind.LastOrderUnconfirmed,
  accepted: IntentNoticeKind.LastOrderAccepted,
  missed: IntentNoticeKind.LastOrderMissed,
  undone: IntentNoticeKind.LastOrderUndone,
} as const;

/** Filter before counting, choosing or dismissing an order on a shared device. */
export function ordersForSide(
  orders: readonly ILastOrder[],
  side: string | null,
): readonly ILastOrder[] {
  return orders.filter(
    ({ order: { intent } }) => !isPrivateVote(intent) || intent.side === side,
  );
}

/** What the client says of the last order, for the player's notice. */
export function lastOrderNotice(
  { order, answer }: ILastOrder,
  count = 1,
): IMultiplayerError | null {
  const label = orderName(order.intent);
  const name = label && count > 1 ? `${label} (1 of ${count})` : label;
  if (!answer || !name) return null;
  const audience = isPrivateVote(order.intent)
    ? { side: order.intent.side }
    : {};
  if (answer.result !== 'refused')
    return {
      ...audience,
      kind: LAST_ORDER_KINDS[answer.result],
      order: name,
      ...(answer.result === 'unconfirmed' &&
        order.intent.kind === 'DeclineConcede' &&
        order.intent.proposalNumber !== undefined && {
          declinedProposal: order.intent.proposalNumber,
        }),
    };
  const { code, reason } = answer;
  return { ...audience, code, reason, order: name };
}

/** A stream change alone says nothing about which orders landed. */
export const PENDING_ORDERS_CLEARED_NOTICE =
  'Some orders were still awaiting an answer. Check their status before giving them again.';

/**
 * A replace-stream replay voids every event the mirror was built from; the
 * replayed events that follow replace it. A player is told when the game
 * master went back, and when orders were still awaiting an answer.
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
