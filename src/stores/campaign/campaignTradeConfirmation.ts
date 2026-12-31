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
  /** A save that sent the trade got no answer: it can be stored or still land. */
  unanswered: boolean;
  /** The version its last save was sent at. */
  readonly sentAt: number | undefined;
  recovered?: SerializedCampaign;
  noteSent(body: SerializedCampaignBody, baseVersion: number): void;
  current(): boolean;
}

let activeTrade: ITradeConfirmation | undefined;

export function confirmingTrade(): ITradeConfirmation | undefined {
  return activeTrade;
}

/** Trades whose check ended with the trade still on the page, not saved. */
let unsaved: readonly ITradeConfirmation[] = [];

/** Old write IDs and their campaign snapshots belong only to this save base. */
export function releaseUnsavedTrades(): void {
  unsaved = [];
}

/**
 * The check of `trade` ended without a save, and the page keeps it: one of its
 * saves can be stored or still land, or a later edit was made on it.
 */
export function keepUnsavedTrade(
  trade: ITradeConfirmation,
  baseVersion: number,
): void {
  // A queued save can already have advanced the version during confirmation.
  if (trade.sentAt !== baseVersion) return;
  unsaved = [...unsaved.filter((kept) => kept.current()), trade];
}

/**
 * The trades a save at `baseVersion` sends along, oldest first: those kept
 * unsaved and the one being confirmed. The former block nothing. Once the
 * version has moved, the source has stored them or can no longer take them.
 */
export function carriedTrades(
  baseVersion: number,
): readonly ITradeConfirmation[] {
  const trades = unsaved.filter((kept) => kept.sentAt === baseVersion);
  if (activeTrade) trades.push(activeTrade);
  return trades.filter((trade) => trade.current());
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
  let sentAt: number | undefined;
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
    get sentAt() {
      return sentAt;
    },
    noteSent(body: SerializedCampaignBody, baseVersion: number): void {
      sent = body;
      sentAt = baseVersion;
    },
    current(): boolean {
      return isOpen() && holdsTrade(sent);
    },
  };
  activeTrade = trade;
  return trade;
}
