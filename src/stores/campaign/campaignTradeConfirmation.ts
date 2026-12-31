/** Coordinate saves with a provisional trade, without holding the write queue. */
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';

import type { ICampaignSaveOptions } from './useCampaignPersistenceStore';

export interface ITradeConfirmation {
  readonly isCoop: () => boolean;
  readonly isOpen: () => boolean;
  readonly unchangedSince: () => boolean;
  readonly settled: Promise<void>;
  finish(): void;
  unanswered: boolean;
  recovered?: SerializedCampaign;
  noteSent(body: SerializedCampaignBody): void;
  current(): boolean;
}

let activeTrade: ITradeConfirmation | undefined;

export function confirmingTrade(): ITradeConfirmation | undefined {
  return activeTrade;
}

/** Another trade must not have its pre-save send this one's provisional edits. */
export function tradeWaiting(): string | undefined {
  if (activeTrade?.current())
    return 'Wait for the current trade to finish and try again.';
}

/**
 * Wait outside the queue so the trade can still retry. A later host edit
 * carries the trade itself. Save Now on its own must wait before even
 * stamping a new update time, which would look like another edit.
 */
export function tradeBeforeSave(
  options?: ICampaignSaveOptions,
): Pick<ITradeConfirmation, 'settled' | 'current'> | undefined {
  if (options?.confirmTrade || options?.pilotRecords) return;
  const trade = activeTrade;
  if (trade?.current() && (!trade.isCoop() || trade.unchangedSince()))
    return trade;
}

/** Keep one check across all attempts to confirm the same trade. */
export function beginTradeConfirmation(
  isOpen: () => boolean,
  unchangedSince: () => boolean,
  isCoop: () => boolean,
  holdsTrade: (sent?: SerializedCampaignBody) => boolean,
): ITradeConfirmation {
  let sent: SerializedCampaignBody | undefined;
  let release!: () => void;
  const settled = new Promise<void>((resolve) => {
    release = resolve;
  });
  const trade: ITradeConfirmation = {
    isOpen,
    unchangedSince,
    isCoop,
    settled,
    finish() {
      if (activeTrade === trade) activeTrade = undefined;
      release();
    },
    unanswered: false,
    noteSent(body: SerializedCampaignBody): void {
      sent = body;
    },
    current(): boolean {
      return isOpen() && holdsTrade(sent);
    },
  };
  activeTrade = trade;
  return trade;
}
