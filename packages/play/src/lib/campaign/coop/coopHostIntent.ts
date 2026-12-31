import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICampaignApplyGmInterventionIntent,
  ICampaignEvent,
  ICampaignIntent,
} from '@/types/campaign/CampaignSync';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  campaignEventFromMessage,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

/** The refusal when the campaign's co-op match has no active host transport. */
export const NO_LIVE_HOST = 'no live host connection';

/**
 * What came of an order. `unconfirmed` is not a refusal: the order was sent and
 * no answer to it arrived, so the campaign host may have carried it out.
 */
export type CoopHostAnswer =
  | { readonly kind: 'accepted' }
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'unconfirmed' };

export interface ICoopHostOrder {
  /** The same for two presses that ask for the same thing. */
  readonly key: string;
  readonly intent: ICampaignIntent | ICampaignApplyGmInterventionIntent;
  /** Whether `event` shows that this was carried out. */
  readonly isDoneBy: (event: ICampaignEvent) => boolean;
  /**
   * The same thing can be wanted twice. Another order then makes the same
   * event, so only the ack accepts this one; and an event that shows it done
   * after its answer was lost ends it, so that the next press is a new order.
   */
  readonly canRecur?: true;
}

interface IOpenOrder {
  readonly intent: ICoopHostOrder['intent'];
  sends: number;
  /** Ends the listening that goes on after the answer was lost. */
  readonly stops: (() => void)[];
}

/** The orders without an answer yet, by match, campaign and key. */
const openOrders = new Map<string, IOpenOrder>();

/**
 * Whether the server looked for an earlier copy of the order before it said no.
 * It answers a command it has carried out with an ack, but turns one away
 * unread while the session is closed, paused or rebuilding.
 */
const wasLookedUp = ({
  code,
  reason,
}: Extract<IServerMessage, { kind: 'Error' }>): boolean =>
  code === 'INVALID_INTENT' && reason !== 'session-closed';

/**
 * Send `order` to `campaign`'s live co-op host and resolve with what came of
 * it. The ack or Error that names the intent answers it, or an event that shows
 * it done. There is no timeout: while the connection stands, an order without
 * an answer stays pending. When the connection is lost the answer is
 * `unconfirmed`, and the same order sent again repeats the same intent, which
 * the server carries out once and answers with the ack alone.
 */
export function sendCoopHostIntent(
  campaign: ICampaign,
  order: ICoopHostOrder,
): Promise<CoopHostAnswer> {
  const matchId = getCoopMatchId(campaign.coopSession);
  const key = JSON.stringify([
    matchId,
    campaign.id,
    order.intent.kind,
    order.key,
  ]);
  const earlier = openOrders.get(key);
  const transport = getActiveCampaignSyncTransport(matchId);
  if (
    transport?.role !== 'host' ||
    (transport.campaignId ?? campaign.id) !== campaign.id
  )
    return Promise.resolve(
      earlier
        ? { kind: 'unconfirmed' }
        : { kind: 'refused', reason: NO_LIVE_HOST },
    );
  const open = earlier ?? { intent: order.intent, sends: 0, stops: [] };
  openOrders.set(key, open);
  open.stops.splice(0).forEach((stop) => stop());
  open.sends += 1;

  return new Promise((resolve) => {
    let isSent = false;
    let isOver = false;
    const stops: (() => void)[] = [];
    const stop = (): void => stops.forEach((off) => off());
    const settle = (answer: CoopHostAnswer): void => {
      isOver = true;
      stop();
      if (openOrders.get(key) === open) openOrders.delete(key);
      resolve(answer);
    };
    const lose = (reason: string): void => {
      // What never left this page was not carried out.
      if (!isSent && open.sends === 1) {
        settle({ kind: 'refused', reason });
        return;
      }
      if (isOver) return;
      isOver = true;
      if (order.canRecur) open.stops.push(stop);
      else stop();
      resolve({ kind: 'unconfirmed' });
    };
    stops.push(
      transport.onFrame((message) => {
        if (message.matchId !== matchId) return;
        if (message.kind === 'IntentAck') {
          if (message.intentId === open.intent.intentId)
            settle({ kind: 'accepted' });
          return;
        }
        if (message.kind === 'Error') {
          if (message.intentId !== open.intent.intentId) return;
          const reason = message.reason ?? message.code;
          if (open.sends === 1 || wasLookedUp(message))
            settle({ kind: 'refused', reason });
          else lose(reason);
          return;
        }
        const event =
          message.kind === 'CampaignEvent'
            ? campaignEventFromMessage(message)
            : null;
        if (
          event?.campaignId === campaign.id &&
          isOver === Boolean(order.canRecur) &&
          order.isDoneBy(event)
        )
          settle({ kind: 'accepted' });
      }),
      transport.onError((error) =>
        lose(error instanceof Error ? error.message : 'campaign sync error'),
      ),
      transport.onClose?.(() => {
        lose('campaign connection closed');
        stop();
      }) ?? (() => undefined),
    );
    if (isOver) {
      stop();
      return;
    }
    try {
      transport.sendHostIntent(open.intent);
      isSent = true;
    } catch (error) {
      lose(error instanceof Error ? error.message : 'co-op push failed');
    }
  });
}
