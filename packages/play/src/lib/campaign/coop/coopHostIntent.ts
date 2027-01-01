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
  type ICampaignSyncTransport,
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

interface IOnceOrder {
  /** The same for two presses that ask for the same thing. */
  readonly key: string;
  readonly intent: ICampaignIntent;
  /** Whether `event` shows that this was carried out. */
  readonly isDoneBy: (event: ICampaignEvent) => boolean;
}

/**
 * The same thing can be wanted twice, and another order then makes the same
 * event. Only the ack accepts this one, and only its sender can repeat it.
 */
interface IRecurringOrder {
  readonly intent: ICampaignApplyGmInterventionIntent;
  /** It was sent before, so the server may have carried it out already. */
  readonly wasSent: boolean;
}

interface IOpenOrder {
  readonly intent: IOnceOrder['intent'] | IRecurringOrder['intent'];
  sends: number;
}

/** The orders without an answer yet, by match, campaign and key. */
const openOrders = new Map<string, IOpenOrder>();

/**
 * Whether an Error that names an order leaves open if it was carried out.
 * `STORE_FAILURE` says so itself. Any other answer to a first send means that
 * it was not; to a repeat it says that only when the server looked for the
 * earlier copy first, and it turns a repeat away unread while the session is
 * closed, paused or rebuilding.
 */
const mayBeSaved = (
  { code, reason }: Extract<IServerMessage, { kind: 'Error' }>,
  isRepeat: boolean,
): boolean =>
  code === 'STORE_FAILURE' ||
  (isRepeat && (code !== 'INVALID_INTENT' || reason === 'session-closed'));

/** The connection this window may send `campaign`'s orders on, if it has one. */
export function coopHostTransport(
  campaign: ICampaign,
): ICampaignSyncTransport | null {
  const transport = getActiveCampaignSyncTransport(
    getCoopMatchId(campaign.coopSession),
  );
  return transport?.role === 'host' &&
    (transport.campaignId ?? campaign.id) === campaign.id
    ? transport
    : null;
}

/**
 * Send `order` to `campaign`'s live co-op host and resolve with what came of
 * it. The ack or Error that names the intent answers it, or an event that shows
 * it done. There is no timeout: while the connection stands, an order without
 * an answer stays pending. When the connection is lost, or the server cannot
 * tell whether it saved the order, the answer is `unconfirmed`. The same order
 * sent again then repeats the same intent, which the server carries out once
 * and answers with the ack alone.
 */
export function sendCoopHostIntent(
  campaign: ICampaign,
  order: IOnceOrder | IRecurringOrder,
): Promise<CoopHostAnswer> {
  const matchId = getCoopMatchId(campaign.coopSession);
  let key: string | null = null;
  let earlier: IOpenOrder | undefined;
  if ('key' in order) {
    const { intent } = order;
    key = JSON.stringify([matchId, campaign.id, intent.kind, order.key]);
    earlier = openOrders.get(key);
  } else if (order.wasSent) earlier = { intent: order.intent, sends: 1 };
  const transport = coopHostTransport(campaign);
  if (!transport)
    return Promise.resolve(
      earlier
        ? { kind: 'unconfirmed' }
        : { kind: 'refused', reason: NO_LIVE_HOST },
    );
  const open = earlier ?? { intent: order.intent, sends: 0 };
  if (key !== null) openOrders.set(key, open);
  open.sends += 1;

  return new Promise((resolve) => {
    let isSent = false;
    let isOver = false;
    const stops: (() => void)[] = [];
    const stop = (): void => stops.forEach((off) => off());
    const settle = (answer: CoopHostAnswer): void => {
      isOver = true;
      stop();
      if (key !== null && openOrders.get(key) === open) openOrders.delete(key);
      resolve(answer);
    };
    /** Ends this wait and leaves the order open. */
    const giveUp = (): void => {
      if (isOver) return;
      isOver = true;
      stop();
      resolve({ kind: 'unconfirmed' });
    };
    const lose = (reason: string): void => {
      // What never left this page was not carried out.
      if (!isSent && open.sends === 1) settle({ kind: 'refused', reason });
      else giveUp();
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
          if (mayBeSaved(message, open.sends > 1)) giveUp();
          else
            settle({ kind: 'refused', reason: message.reason ?? message.code });
          return;
        }
        const event =
          message.kind === 'CampaignEvent'
            ? campaignEventFromMessage(message)
            : null;
        if (
          event?.campaignId === campaign.id &&
          'key' in order &&
          order.isDoneBy(event)
        )
          settle({ kind: 'accepted' });
      }),
      transport.onError((error) =>
        lose(error instanceof Error ? error.message : 'campaign sync error'),
      ),
      transport.onClose?.(() => {
        lose('campaign connection closed');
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
