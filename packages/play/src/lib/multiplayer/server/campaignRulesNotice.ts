/**
 * Live notice that a campaign's public battle rules changed, or that a
 * member reviewed them (`announceRulesReview`).
 *
 * SetHouseRules commits a whole-state `CampaignSnapshotPublished`, and the
 * wire gate withholds that snapshot from a player who was withheld an
 * earlier GM-only fact. Such a player's rules panel then never hears that
 * the rules moved. This module watches the committed log and, only when the
 * public selection (`campaignCommittedHouseRules` with campaign scope) moves,
 * calls each admitted recipient. Recipients send a bare frame naming the
 * match; the client re-reads the rules over its authenticated route.
 *
 * A checkpoint that keeps the public rules is silent, so the notice cannot
 * reveal that a withheld snapshot landed. It carries no sequence, so it
 * advances no delivery or receipt bookkeeping.
 */

import type {
  CampaignEventScope,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { campaignCommittedHouseRules } from '@/lib/campaign/sync/campaignPublicHouseRules';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { logger } from '@/utils/logger';

import { campaignScopeAdmits } from './campaignWireScopeBoundary';

/** The committed log, read once to seed, then followed live. */
export interface ICampaignRulesNoticeSource {
  /** Called after each event is durably committed, in sequence order. */
  readonly subscribe: (listener: (event: ICampaignEvent) => void) => () => void;
  readonly readHistory: () => Promise<readonly ICampaignEvent[]>;
}

export interface ICampaignRulesNoticeRecipient {
  readonly notify: () => void;
  /** Read at each change, so a seat revoked since admission hears nothing. */
  readonly admitted: () => boolean;
}

export interface ICampaignRulesNoticeHub {
  /**
   * Register `recipient` under `key` (one per socket; a second admission
   * replaces the first). Returns a detach that removes only this one.
   */
  readonly admit: (
    key: object,
    recipient: ICampaignRulesNoticeRecipient,
  ) => () => void;
  /** Calls every admitted recipient now. */
  readonly announce: () => void;
}

// Public means admitted to the unproven viewer: campaign scope only.
const PUBLIC_VIEWER = { participantId: null, isGm: false } as const;
const admitsPublic = (scope: CampaignEventScope): boolean =>
  campaignScopeAdmits(scope, PUBLIC_VIEWER);
const rulesKey = (rules: CampaignHouseRules | undefined): string =>
  canonicalizeJsonV1(rules ?? null);

/**
 * Call `changed` after each live committed event that moves the public
 * rules. Subscribes first, then seeds from the history; live events that
 * arrive before the seed wait, and those the history already holds are
 * skipped. A failed read unsubscribes, reports through `failed` and never
 * calls `changed`.
 */
export function watchPublicRulesChanges(
  source: ICampaignRulesNoticeSource,
  changed: () => void,
  failed: (error: unknown) => void,
): () => void {
  let seeded = false;
  let stopped = false;
  let through = -1;
  let current: CampaignHouseRules | undefined;
  const waiting: ICampaignEvent[] = [];

  const step = (event: ICampaignEvent): void => {
    if (event.sequence <= through) return;
    through = event.sequence;
    const next = campaignCommittedHouseRules([event], admitsPublic, current);
    if (rulesKey(next) === rulesKey(current)) return;
    current = next;
    changed();
  };

  const unsubscribe = source.subscribe((event) => {
    if (stopped) return;
    if (seeded) step(event);
    else waiting.push(event);
  });
  source.readHistory().then(
    (history) => {
      if (stopped) return;
      current = campaignCommittedHouseRules(history, admitsPublic);
      through = history.reduce((max, e) => Math.max(max, e.sequence), -1);
      seeded = true;
      for (const event of waiting.splice(0)) step(event);
    },
    (error: unknown) => {
      if (stopped) return;
      stopped = true;
      waiting.length = 0;
      unsubscribe();
      failed(error);
    },
  );
  return () => {
    if (stopped) return;
    stopped = true;
    waiting.length = 0;
    unsubscribe();
  };
}

const hubs = new WeakMap<object, ICampaignRulesNoticeHub>();

/**
 * The one notice hub for `owner` (a campaign registry entry). It holds a
 * commit subscription only while a recipient is admitted: the first
 * admission subscribes and seeds, the last detach unsubscribes, and after a
 * failed seed the next admission starts again.
 */
export function campaignRulesNoticeHub(
  owner: object,
  source: ICampaignRulesNoticeSource,
): ICampaignRulesNoticeHub {
  const existing = hubs.get(owner);
  if (existing) return existing;

  const recipients = new Map<object, ICampaignRulesNoticeRecipient>();
  let stop: (() => void) | null = null;
  const notifyAll = (): void => {
    for (const recipient of Array.from(recipients.values())) {
      try {
        if (recipient.admitted()) recipient.notify();
      } catch (error) {
        logger.warn('campaign rules notice could not reach a recipient', error);
      }
    }
  };
  const start = (): void => {
    stop = watchPublicRulesChanges(source, notifyAll, (error) => {
      logger.warn('campaign rules notice could not read the log', error);
      // The failed watch already unsubscribed itself.
      stop = null;
    });
  };
  const hub: ICampaignRulesNoticeHub = {
    announce: notifyAll,
    admit: (key, recipient) => {
      recipients.set(key, recipient);
      if (stop === null) start();
      return () => {
        if (recipients.get(key) !== recipient) return;
        recipients.delete(key);
        if (recipients.size > 0) return;
        stop?.();
        stop = null;
      };
    },
  };
  hubs.set(owner, hub);
  return hub;
}

/**
 * A member of `owner`'s campaign reviewed the rules: the count of members
 * still to review them, which every member may read, has changed.
 */
export function announceRulesReview(owner: object): void {
  hubs.get(owner)?.announce();
}
