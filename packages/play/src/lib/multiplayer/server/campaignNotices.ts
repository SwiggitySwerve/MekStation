/**
 * Bare live notices to the members of a campaign: its public battle rules
 * changed or a member reviewed them (`announceRulesReview`), its public
 * forces changed, or the game master acted in private. The names and roles of
 * the forces are in the saved record only, so the save itself announces them
 * (`announceForceDetails`).
 *
 * Rules and forces are saved in a whole-state `CampaignSnapshotPublished`,
 * and the wire gate withholds that snapshot from a player who was withheld an
 * earlier GM-only fact. Such a player's pages then never hear that they moved.
 * This module watches the committed log and calls each admitted recipient when
 * a public value moves (`campaignCommittedHouseRules`, `campaignPublicForces`,
 * both with campaign scope), and once for each private act (`privateActKey`).
 * Recipients send a frame that names only the match; the client re-reads over
 * its own routes.
 *
 * A checkpoint that keeps the public values is silent, so no notice reveals
 * that a withheld snapshot landed. A notice carries no sequence, so it
 * advances no delivery or receipt bookkeeping.
 */

import type {
  CampaignEventScope,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { privateActKey } from '@/lib/campaign/sync/campaignPrivateActs';
import { campaignPublicForces } from '@/lib/campaign/sync/campaignPublicForces';
import { campaignCommittedHouseRules } from '@/lib/campaign/sync/campaignPublicHouseRules';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { logger } from '@/utils/logger';

import { campaignScopeAdmits } from './campaignWireScopeBoundary';

/** What a notice says, which is also the kind of the frame that carries it. */
export type CampaignNotice =
  | 'CampaignRulesChanged'
  | 'CampaignForcesChanged'
  | 'GameMasterActed';

/** The committed log, read once to seed, then followed live. */
export interface ICampaignNoticeSource {
  /** Called after each event is durably committed, in sequence order. */
  readonly subscribe: (listener: (event: ICampaignEvent) => void) => () => void;
  readonly readHistory: () => Promise<readonly ICampaignEvent[]>;
}

export interface ICampaignNoticeRecipient {
  readonly notify: (notice: CampaignNotice) => void;
  /** Read at each change, so a seat revoked since admission hears nothing. */
  readonly admitted: () => boolean;
}

export interface ICampaignNoticeHub {
  /**
   * Register `recipient` under `key` (one per socket; a second admission
   * replaces the first). Returns a detach that removes only this one.
   */
  readonly admit: (
    key: object,
    recipient: ICampaignNoticeRecipient,
  ) => () => void;
  /** Calls every admitted recipient now. */
  readonly announce: (notice: CampaignNotice) => void;
}

// Public means admitted to the unproven viewer: campaign scope only.
const PUBLIC_VIEWER = { participantId: null, isGm: false } as const;
const admitsPublic = (scope: CampaignEventScope): boolean =>
  campaignScopeAdmits(scope, PUBLIC_VIEWER);

/** What the log says so far, as far as a notice depends on it. */
interface ICampaignPublicFacts {
  readonly rules?: CampaignHouseRules;
  readonly forces?: ReturnType<typeof campaignPublicForces>;
  /** The latest private act. */
  readonly act: string | null;
}

/** The facts after `events`, which follow those `before` was read from. */
function publicFacts(
  events: readonly ICampaignEvent[],
  before: ICampaignPublicFacts = { act: null },
): ICampaignPublicFacts {
  const { rules, forces } = before;
  return {
    rules: campaignCommittedHouseRules(events, admitsPublic, rules),
    forces: campaignPublicForces(events, admitsPublic, forces),
    act: events.reduce((act, event) => privateActKey(event) ?? act, before.act),
  };
}

const moved = (before: unknown, after: unknown): boolean =>
  canonicalizeJsonV1(before ?? null) !== canonicalizeJsonV1(after ?? null);

/**
 * Call `changed` with each notice a live committed event gives rise to.
 * Subscribes first, then seeds from the history; live events that arrive
 * before the seed wait, and those the history already holds are skipped. A failed read unsubscribes, reports through `failed` and never
 * calls `changed`.
 */
export function watchCampaignNotices(
  source: ICampaignNoticeSource,
  changed: (notice: CampaignNotice) => void,
  failed: (error: unknown) => void,
): () => void {
  let seeded = false;
  let stopped = false;
  let through = -1;
  let current = publicFacts([]);
  const waiting: ICampaignEvent[] = [];

  const step = (event: ICampaignEvent): void => {
    if (event.sequence <= through) return;
    through = event.sequence;
    const before = current;
    current = publicFacts([event], before);
    if (moved(before.rules, current.rules)) changed('CampaignRulesChanged');
    if (moved(before.forces, current.forces)) changed('CampaignForcesChanged');
    if (before.act !== current.act) changed('GameMasterActed');
  };

  const unsubscribe = source.subscribe((event) => {
    if (stopped) return;
    if (seeded) step(event);
    else waiting.push(event);
  });
  source.readHistory().then(
    (history) => {
      if (stopped) return;
      current = publicFacts(history);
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

const hubs = new WeakMap<object, ICampaignNoticeHub>();

/**
 * The one notice hub for `owner` (a campaign registry entry). It holds a
 * commit subscription only while a recipient is admitted: the first
 * admission subscribes and seeds, the last detach unsubscribes, and after a
 * failed seed the next admission starts again.
 */
export function campaignNoticeHub(
  owner: object,
  source: ICampaignNoticeSource,
): ICampaignNoticeHub {
  const existing = hubs.get(owner);
  if (existing) return existing;

  const recipients = new Map<object, ICampaignNoticeRecipient>();
  let stop: (() => void) | null = null;
  const notifyAll = (notice: CampaignNotice): void => {
    for (const recipient of Array.from(recipients.values())) {
      try {
        if (recipient.admitted()) recipient.notify(notice);
      } catch (error) {
        logger.warn('campaign notice could not reach a recipient', error);
      }
    }
  };
  const start = (): void => {
    stop = watchCampaignNotices(source, notifyAll, (error) => {
      logger.warn('campaign notice could not read the log', error);
      // The failed watch already unsubscribed itself.
      stop = null;
    });
  };
  const hub: ICampaignNoticeHub = {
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
  hubs.get(owner)?.announce('CampaignRulesChanged');
}

/** What the record alone says of a force: its name, size, type and role. */
function forceDetails({ forces, combatTeams }: SerializedCampaignBody) {
  return {
    forces: forces.map(([id, { name, forceType, formationLevel }]) => ({
      id,
      name,
      forceType,
      formationLevel,
    })),
    teams: combatTeams ?? [],
  };
}

/** The host saved `after` over `before`: tells the guests if force details moved. */
export function announceForceDetails(
  owner: object,
  before: SerializedCampaignBody,
  after: SerializedCampaignBody,
): void {
  if (
    JSON.stringify(forceDetails(before)) !== JSON.stringify(forceDetails(after))
  )
    hubs.get(owner)?.announce('CampaignForcesChanged');
}
