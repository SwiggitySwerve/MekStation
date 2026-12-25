/**
 * Bare live notices to the members of a campaign: its public battle rules
 * changed or a member reviewed them (`announceRulesReview`), its public
 * forces changed, or the game master acted in private. The names and roles of
 * the forces are in the saved record only, so the save itself announces them
 * (`announceForceDetails`), and only for forces the log has made public. The
 * campaign's House or Clan is there too and is announced the same way.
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

type SavedOver = (
  before: SerializedCampaignBody,
  after: SerializedCampaignBody,
) => void;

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
  /** The host saved `after` over `before`. */
  readonly saved: SavedOver;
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

/** What the record alone says of one force: its name, size, type and role. */
function forceDetails(
  { forces, combatTeams }: SerializedCampaignBody,
  forceId: string,
): string | null {
  const force = forces.find(([id]) => id === forceId)?.[1];
  if (!force) return null;
  const { name, forceType, formationLevel } = force;
  const teams = combatTeams?.filter((team) => team.forceId === forceId) ?? [];
  return JSON.stringify([name, forceType, formationLevel, teams]);
}

/**
 * Whether the details of a force that is public now differ between two saves.
 * A force only one of them holds is new or gone, which the log itself tells.
 */
function publicDetailsMoved(
  { forces }: ICampaignPublicFacts,
  before: SerializedCampaignBody,
  after: SerializedCampaignBody,
): boolean {
  return Object.keys({ ...forces?.forceUnits, ...forces?.forceCommand }).some(
    (forceId) => {
      const was = forceDetails(before, forceId);
      const is = forceDetails(after, forceId);
      return was !== null && is !== null && was !== is;
    },
  );
}

/**
 * Call `changed` with each notice a live committed event, or a save told
 * through `saved`, gives rise to. Subscribes first, then seeds from the
 * history; events and saves that arrive before the seed wait in order, and
 * events the history already holds are skipped. A failed read unsubscribes,
 * reports through `failed` and never calls `changed`.
 */
export function watchCampaignNotices(
  source: ICampaignNoticeSource,
  changed: (notice: CampaignNotice) => void,
  failed: (error: unknown) => void,
): { readonly stop: () => void; readonly saved: SavedOver } {
  let seeded = false;
  let stopped = false;
  let through = -1;
  let current = publicFacts([]);
  const waiting: (() => void)[] = [];

  const step = (event: ICampaignEvent): void => {
    if (event.sequence <= through) return;
    through = event.sequence;
    const before = current;
    current = publicFacts([event], before);
    if (moved(before.rules, current.rules)) changed('CampaignRulesChanged');
    if (moved(before.forces, current.forces)) changed('CampaignForcesChanged');
    if (before.act !== current.act) changed('GameMasterActed');
  };

  const onceSeeded = (act: () => void): void => {
    if (stopped) return;
    if (seeded) act();
    else waiting.push(act);
  };

  const unsubscribe = source.subscribe((event) =>
    onceSeeded(() => step(event)),
  );
  source.readHistory().then(
    (history) => {
      if (stopped) return;
      current = publicFacts(history);
      through = history.reduce((max, e) => Math.max(max, e.sequence), -1);
      seeded = true;
      for (const act of waiting.splice(0)) act();
    },
    (error: unknown) => {
      if (stopped) return;
      stopped = true;
      waiting.length = 0;
      unsubscribe();
      failed(error);
    },
  );
  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      waiting.length = 0;
      unsubscribe();
    },
    saved: (before, after) =>
      onceSeeded(() => {
        if (
          before.factionId !== after.factionId ||
          publicDetailsMoved(current, before, after)
        )
          changed('CampaignForcesChanged');
      }),
  };
}

const HUBS_SLOT_KEY = Symbol.for('mekstation.multiplayer.campaignNoticeHubs');

type GlobalHubsSlot = typeof globalThis & {
  [HUBS_SLOT_KEY]?: WeakMap<object, ICampaignNoticeHub>;
};

/**
 * The hubs of the process, held on globalThis like the campaign registry whose
 * entries own them: the socket admits a guest in one module graph of the
 * server, and the campaign route announces a save in another.
 */
const hubs = ((globalThis as GlobalHubsSlot)[HUBS_SLOT_KEY] ??= new WeakMap<
  object,
  ICampaignNoticeHub
>());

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
  let watch: ReturnType<typeof watchCampaignNotices> | null = null;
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
    watch = watchCampaignNotices(source, notifyAll, (error) => {
      logger.warn('campaign notice could not read the log', error);
      // The failed watch already unsubscribed itself.
      watch = null;
    });
  };
  const hub: ICampaignNoticeHub = {
    announce: notifyAll,
    saved: (before, after) => watch?.saved(before, after),
    admit: (key, recipient) => {
      recipients.set(key, recipient);
      if (watch === null) start();
      return () => {
        if (recipients.get(key) !== recipient) return;
        recipients.delete(key);
        if (recipients.size > 0) return;
        watch?.stop();
        watch = null;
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

/**
 * The host saved `after` over `before`: tells the guests if the campaign's
 * House or Clan changed, or the name, size, type or role of a public force. A force the log has not made public
 * is passed over in silence.
 */
export function announceForceDetails(
  owner: object,
  before: SerializedCampaignBody,
  after: SerializedCampaignBody,
): void {
  hubs.get(owner)?.saved(before, after);
}
