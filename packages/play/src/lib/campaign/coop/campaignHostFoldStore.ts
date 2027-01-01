/**
 * Module-scoped owner of the GM's authoritative folds (P2CG1G1, CF11/M2),
 * the host counterpart of the guest's campaign mirror store. It holds one
 * lineage for each campaign this browser hosts. A rebind continues it only on
 * the same live transport bound to the same campaign and match, so a remount
 * keeps the fold and launch facts later frames build on. Any other binding (an
 * unbound transport, a replacement after a rejoin) starts a fresh cell at
 * EMPTY, which a writer still holding the old cell cannot reach. A new
 * connection of the same match changes nothing in the campaign on the page, so
 * its cell keeps the revision that campaign includes. The browser's copy of the
 * campaign carries the same facts to the page after a reload. Cached view state
 * only: never readiness or durable proof.
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { ICoopSession } from '@/types/campaign/CoopSession';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  getActiveCampaignSyncTransport,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

import {
  EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD,
  type ICampaignAuthoritativeFold,
  type ICampaignFoldMark,
  markCampaignFold,
} from './campaignAuthoritativeFold';

/** The part of the shared state that an install puts on the campaign. */
export type SharedCampaignFunds = Pick<
  ICampaignAuthoritativeState,
  'balance' | 'factionStanding'
>;

/** The cell the GM's campaign mirror writes. */
export interface ICampaignHostFoldCell {
  current: ICampaignAuthoritativeFold;
  /**
   * The log revision the host's campaign includes (2.3.61), which its save
   * names: a snapshot's payload revision, else the folded event's sequence.
   * Behind `current.lastSequence` while the fold waits for an unsaved change
   * of the host to be saved, or for the campaign to be opened again.
   */
  revision?: number;
  /**
   * The session object of the campaign `installed` was put on. An edit keeps
   * that object; a copy read from the server or the browser has another.
   */
  copy?: ICoopSession;
  /**
   * What an earlier connection heard last, while `revision` is still the one
   * from there: nothing has been installed on this connection yet.
   */
  heard?: ICampaignFoldMark;
  /**
   * The shared money and standings under the host's own changes: of the state,
   * the row or the confirmed save the campaign took last. Always a new object,
   * so that a save can tell whether the campaign took anything since.
   */
  builtOn?: SharedCampaignFunds;
  /**
   * The `builtOn` that the server's history no longer has. While that is still
   * the same object, it lets no room state on this page. It goes on telling a
   * change of the host after a reload.
   */
  lostBase?: SharedCampaignFunds;
  /**
   * How far the log was when the server last answered a read or a save. Before
   * `current` is there, it can be older than the saved row.
   */
  logHead?: number;
  /** This page took the campaign from the browser, with its unsaved changes. */
  isStoredCopy?: true;
  /**
   * The fold lacks frames of the stream, so only a full baseline may move it:
   * an event builds on the ones before it.
   */
  behind: boolean;
  /** The shared state last put on the host's campaign. */
  installed?: ICampaignAuthoritativeState;
  /** That state included the saved row, and not only orders before it. */
  installedRow?: boolean;
  /** The campaign shows events that no save of the host has carried yet. */
  unsaved?: boolean;
  /** The saved row stands beside the log, so neither goes on the other. */
  isApart?: true;
  /** The last baseline said whether each event also rewrites the saved row. */
  rowFollowsLog?: boolean;
  /** What `current` holds beyond the host's campaign, not installed there yet. */
  waiting?: { readonly serverState: boolean; readonly revision?: number };
}

export interface ICampaignHostFoldBinding {
  readonly campaignId: string;
  readonly matchId: string;
  readonly transport: ICampaignSyncTransport;
  /** The transport was in use already, so its baseline may be gone by. */
  readonly reused: boolean;
}

interface IHostFoldLineage {
  readonly matchId: string;
  /** None on a new page that has not connected yet. */
  readonly transport?: ICampaignSyncTransport;
  readonly cell: ICampaignHostFoldCell;
}

/** By campaign id. A closed connection leaves its revision for later saves. */
const held = new Map<string, IHostFoldLineage>();

/**
 * The held host fold's revision, when this graph holds one for `campaignId`.
 * One from an earlier connection counts only for the copy it was installed on,
 * which `copy`, the session of the open campaign, tells.
 */
export function heldCampaignHostFoldRevision(
  campaignId: string,
  copy?: ICoopSession,
): number | undefined {
  const cell = held.get(campaignId)?.cell;
  return cell?.heard && cell.copy !== copy ? undefined : cell?.revision;
}

/**
 * What the browser's copy of a host campaign was built on. The page after a
 * reload has no other way to tell a change of the host the server never got
 * from money the server has since moved.
 */
export interface ICampaignHostBase {
  readonly matchId: string;
  /** None when the copy is not the one that revision was installed on. */
  readonly revision?: number;
  /** None when no page of the campaign was connected yet. */
  readonly heard?: ICampaignFoldMark;
  readonly builtOn: SharedCampaignFunds;
}

const bases = new WeakMap<ICampaignHostFoldCell, ICampaignHostBase>();

/**
 * The base to store with the open campaign, whose session is `copy`. The same
 * object while nothing in it changed, so that an unchanged copy stays unwritten.
 */
export function campaignHostBase(
  campaignId: string,
  copy: ICoopSession,
): ICampaignHostBase | undefined {
  const lineage = held.get(campaignId);
  if (!lineage) return undefined;
  const { cell, matchId } = lineage;
  const { builtOn } = cell;
  const heard = cell.heard ?? markCampaignFold(cell.current);
  if (!builtOn) return undefined;
  const revision = cell.copy === copy ? cell.revision : undefined;
  const last = bases.get(cell);
  if (
    last?.revision === revision &&
    last?.heard?.lastSequence === heard?.lastSequence &&
    last?.heard?.digest === heard?.digest &&
    last?.builtOn === builtOn
  )
    return last;
  const base = { matchId, revision, heard, builtOn };
  bases.set(cell, base);
  return base;
}

/** An unreadable base counts as none. */
function isHostBase(value: unknown): value is ICampaignHostBase {
  const base = value as Partial<ICampaignHostBase> | null | undefined;
  return (
    typeof base?.matchId === 'string' &&
    (base.revision === undefined || Number.isSafeInteger(base.revision)) &&
    (base.heard === undefined ||
      (Number.isSafeInteger(base.heard?.lastSequence) &&
        typeof base.heard?.digest === 'string')) &&
    Number.isFinite(base.builtOn?.balance) &&
    typeof base.builtOn?.factionStanding === 'object' &&
    base.builtOn.factionStanding !== null
  );
}

const fundsOf = (
  balance: number,
  standings: ICampaign['factionStandings'] = {},
): SharedCampaignFunds => ({
  balance,
  factionStanding: Object.fromEntries(
    Object.entries(standings).map(([id, { regard }]) => [id, regard]),
  ),
});

/** The server answered with a record while the log stood at `head`. */
export function noteCampaignLogHead(campaignId: string, head: number): void {
  const cell = held.get(campaignId)?.cell;
  if (cell && Number.isSafeInteger(head))
    cell.logHead = Math.max(cell.logHead ?? 0, head);
}

/** What the open campaign of this host was built on last, if known. */
export const heldCampaignHostFunds = (
  campaignId: string,
): SharedCampaignFunds | undefined => held.get(campaignId)?.cell.builtOn;

/**
 * Whether what the room put on the campaign last is only orders from before
 * its saved row, in a log that the row joins.
 */
export const showsOrdersBeforeHostRow = (campaignId: string): boolean => {
  const cell = held.get(campaignId)?.cell;
  return cell !== undefined && !cell.installedRow && !cell.isApart;
};

/**
 * The page has this row of its host campaign, whose session is `copy`, and is
 * built on it from now on. With `keepsCopy` the row did not go on the page: a
 * copy that says what it was built on knows better.
 */
export function noteCampaignHostRow(
  copy: ICoopSession | undefined,
  { campaignId, body }: SerializedCampaign,
  keepsCopy = false,
): void {
  const matchId = getCoopMatchId(copy);
  if (copy?.mode !== 'host' || !matchId) return;
  const lineage = held.get(campaignId);
  const cell = lineage?.matchId === matchId ? lineage.cell : undefined;
  const builtOn = fundsOf(body.finances.balance, body.factionStandings);
  if (cell) {
    if (!keepsCopy || !cell.builtOn) cell.builtOn = builtOn;
  } else {
    const current = EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD;
    held.set(campaignId, {
      matchId,
      cell: { current, behind: false, builtOn },
    });
  }
}

/**
 * Where a copy of the campaign stands in the log. It belongs to that copy: one
 * that takes its place on the page can lack orders this one has.
 */
export type ICampaignHostPlace = Pick<
  ICampaignHostFoldCell,
  'revision' | 'builtOn' | 'installed'
> & { readonly cell: ICampaignHostFoldCell };

/** Where the open campaign stands now, for whoever may put it back later. */
export function campaignHostPlace(
  campaignId: string,
): ICampaignHostPlace | undefined {
  const cell = held.get(campaignId)?.cell;
  if (!cell) return undefined;
  const { revision, builtOn, installed } = cell;
  return { cell, revision, builtOn, installed };
}

/** The log revision that `current` stands for, once it holds a state. */
export const foldRevision = ({
  current,
}: ICampaignHostFoldCell): number | undefined =>
  current.lastSequence >= 0 ? current.lastSequence : undefined;

/**
 * `campaign` takes the place of the open one of its host. Call it before the
 * write, which also stores the base. No connection has to be there: what the
 * cell says of the campaign has to change with it, or the next save would claim
 * orders whose cost is gone. A copy with a place goes back to that, and what
 * the room installed since waits to be put on it again. Any other copy is a row
 * of the server: it names no revision, so the server goes by what it recorded
 * for the row, and the row's own money is what later changes are told by.
 */
export function replaceCampaignHostCopy(
  campaign: ICampaign,
  place?: ICampaignHostPlace,
): void {
  const { id, coopSession, finances, factionStandings } = campaign;
  const lineage = held.get(id);
  if (
    coopSession?.mode !== 'host' ||
    !lineage ||
    lineage.matchId !== getCoopMatchId(coopSession)
  )
    return;
  const { cell } = lineage;
  if (place && cell.installed && cell.installed !== place.installed)
    cell.waiting = {
      serverState: (cell.waiting?.serverState ?? true) && !cell.unsaved,
      revision: foldRevision(cell),
    };
  // Another connection can have numbered its orders anew.
  const here = place?.cell === cell ? place : undefined;
  cell.revision = here?.revision;
  cell.installed = here?.installed;
  cell.builtOn =
    place?.builtOn ?? fundsOf(finances.balance.amount, factionStandings);
}

/**
 * The server stored the campaign beside the log of its room, which it closed.
 * What this page heard of that log, or still hears, stays off the campaign.
 */
export function keepCampaignHostApart(campaignId: string): void {
  const cell = held.get(campaignId)?.cell;
  if (cell) cell.isApart = true;
}

/**
 * A new page took its host campaign from the browser, with this base. A page
 * that had a connection knows better. Without a base, only the row can tell
 * whether the host changed the copy. One that never had a row is taken as it
 * is, so that at least the changes from here on are known.
 */
export function restoreCampaignHostBase(
  { id, coopSession: copy, finances, factionStandings }: ICampaign,
  stored: unknown,
  hasRow: boolean,
): void {
  const matchId = getCoopMatchId(copy);
  if (copy?.mode !== 'host' || !matchId || held.has(id)) return;
  const base =
    isHostBase(stored) && stored.matchId === matchId ? stored : undefined;
  const { revision, heard } = base ?? {};
  const builtOn =
    base?.builtOn ??
    (hasRow ? undefined : fundsOf(finances.balance.amount, factionStandings));
  const current = EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD;
  held.set(id, {
    matchId,
    cell: {
      current,
      behind: false,
      revision,
      copy,
      heard,
      builtOn,
      isStoredCopy: true,
    },
  });
}

/** The shared state last put on the open campaign of this host. */
export function heldCampaignHostState(
  campaignId: string,
): ICampaignAuthoritativeState | undefined {
  return held.get(campaignId)?.cell.installed;
}

/**
 * The fold cell for one host binding: the held cell when the binding is to the
 * same campaign and match on the same registered transport, otherwise a fresh
 * cell at EMPTY that replaces it. On another connection of the same match that
 * one takes over which revision the host's campaign includes.
 */
export function claimCampaignHostFold(binding: ICampaignHostFoldBinding): {
  readonly cell: ICampaignHostFoldCell;
  readonly continued: boolean;
} {
  const { campaignId, matchId, transport, reused } = binding;
  const lineage = held.get(campaignId);
  if (
    lineage?.transport === transport &&
    lineage.matchId === matchId &&
    transport.campaignId === campaignId &&
    getActiveCampaignSyncTransport(matchId) === transport
  )
    return { cell: lineage.cell, continued: true };
  const before = lineage?.matchId === matchId ? lineage.cell : undefined;
  const cell: ICampaignHostFoldCell = {
    current: EMPTY_CAMPAIGN_AUTHORITATIVE_FOLD,
    behind: reused,
    revision: before?.revision,
    copy: before?.copy,
    heard: (before && markCampaignFold(before.current)) ?? before?.heard,
    builtOn: before?.builtOn,
    lostBase: before?.lostBase,
    isStoredCopy: before?.isStoredCopy,
  };
  transport.resumeFrom?.(() => (cell.behind ? -1 : cell.current.lastSequence));
  held.set(campaignId, { matchId, transport, cell });
  return { cell, continued: false };
}
