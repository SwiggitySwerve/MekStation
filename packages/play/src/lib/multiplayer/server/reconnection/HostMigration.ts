/**
 * HostMigration — promote a surviving human seat to `hostPlayerId` when
 * the player holding host privilege loses their connection.
 *
 * In the
 * server-authoritative model the authoritative `InteractiveSession`
 * lives on the *server*, not on the host's client. The "host" is just
 * the player holding `hostPlayerId` for privileged operations (close
 * match, lobby overrides, `MarkSeatAi` / `ForfeitMatch`). When the
 * host's *socket* drops the engine keeps running — host migration is
 * therefore not a state-transfer problem, it is a *privilege
 * reassignment* problem.
 *
 * Algorithm:
 *   1. Only act when the dropped player actually held `hostPlayerId`.
 *   2. Pick the longest-connected surviving human seat — the seat
 *      whose occupying player still has at least one attached socket,
 *      ranked by the earliest `connectedAt` (most stable connection).
 *   3. Persist the new `hostPlayerId` via `updateMatchMeta` and
 *      broadcast `HostMigrated` to every connected client.
 *   4. If NO human seat survives, do nothing — the match falls through
 *      to the grace path and completes cleanly on grace
 *      expiry. The caller runs the grace path independently.
 *
 * The first host of the match gets the role back when they return within
 * `RECONNECT_GRACE_MS` of losing it (`returnToFirstHost`); a reload is
 * enough to lose it. After that it stays where it is while the present host
 * is connected; one who is not leaves the role to the first host at any time,
 * for instance after a server restart. Only the first host
 * has this right, never one who took over in between, so the role cannot
 * bounce between players. They must still hold a seat they lost it in:
 * a player whose seats all went to the computer and who comes back to watch
 * would otherwise see both sides of a match with hidden information. What the
 * stand-in did meanwhile stays valid.
 * Exception: when the dropped host holds the durable
 * campaign GM seat (`campaign_session_participant.seat = 'gm'`),
 * migration is refused, `hostPlayerId` never changes, and that same
 * GM reconnecting still holds host-gm authority. Ordinary non-campaign
 * matches are unchanged.
 */

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { nowIso, RECONNECT_GRACE_MS } from '@/types/multiplayer/Protocol';
import { itemAt } from '@/utils/indexed';

import type { IMatchMeta, IMatchStore } from '../IMatchStore';
import type { ICampaignGmHostProbe } from './campaignGmHostProbe';

import { isClaimedSeat, isSpectatorPlayer } from '../lobby/spectatorSeats';

/**
 * The slice of host state `migrateHostIfNeeded` needs. The host
 * implements this port; keeping it explicit makes the host ↔ migration
 * coupling one-directional and unit-testable.
 */
export interface IHostMigrationContext {
  readonly matchId: string;
  readonly store: IMatchStore;
  /** Player ids that currently have at least one attached socket. */
  readonly connectedSince: () => ReadonlyMap<string, number>;
  readonly broadcast: (message: IServerMessage) => void;
  /**
   * Optional durable GM probe. WHEN omitted, D4 migration is unchanged
   * (plain tactical matches; tests that pin successor promotion).
   * WHEN present and it answers true, the dropped host is the campaign
   * GM and privilege must stay put.
   */
  readonly campaignGmHost?: ICampaignGmHostProbe;
}

/**
 * Result of a migration attempt — surfaced so the host and tests can
 * assert what happened without re-reading the store.
 */
export interface IHostMigrationResult {
  /** True iff `hostPlayerId` was reassigned. */
  readonly migrated: boolean;
  /** The new host player id when `migrated` is true. */
  readonly newHostPlayerId?: string;
  /** The prior host player id when `migrated` is true. */
  readonly previousHostPlayerId?: string;
  /**
   * Why migration did not happen. Only set for the game-master refusals
   * so existing `{ migrated: false }` returns stay byte-identical.
   */
  readonly reason?: 'campaign-gm' | 'game-master';
}

/**
 * If `droppedPlayerId` held host privilege, promote the
 * longest-connected surviving human seat to `hostPlayerId`. Safe to
 * call for any dropped player — it is a no-op when the dropped player
 * was not the host, when no surviving human seat exists, or when the
 * dropped host is the durable campaign GM.
 */
export async function migrateHostIfNeeded(
  ctx: IHostMigrationContext,
  droppedPlayerId: string,
): Promise<IHostMigrationResult> {
  let meta: IMatchMeta;
  try {
    meta = await ctx.store.getMatchMeta(ctx.matchId);
  } catch {
    return { migrated: false };
  }
  // Only the host losing their connection triggers a migration.
  if (meta.hostPlayerId !== droppedPlayerId) {
    return { migrated: false };
  }
  // Migration is meaningful only for an in-flight match.
  if (meta.status !== 'active') {
    return { migrated: false };
  }

  // A mission retains the campaign host; a tactical survivor is not its GM.
  if (meta.coopMission) return { migrated: false, reason: 'campaign-gm' };

  // Whoever runs a match with hidden information has seen both sides. Nobody
  // who plays in it may take that over, and they get it back on return.
  if (
    meta.config.fogOfWar === true &&
    isSpectatorPlayer(meta.seats ?? [], droppedPlayerId)
  )
    return { migrated: false, reason: 'game-master' };

  const gmRefusal = await refuseIfCampaignGm(ctx, meta, droppedPlayerId);
  if (gmRefusal !== null) return gmRefusal;

  const successor = pickSuccessor(
    meta.seats ?? [],
    meta.hostPlayerId,
    ctx.connectedSince(),
  );
  if (!successor) {
    // No surviving human seat — the grace path handles it.
    return { migrated: false };
  }

  const slotIds = (meta.seats ?? [])
    .filter(({ occupant }) => occupant?.playerId === droppedPlayerId)
    .map(({ slotId }) => slotId);
  try {
    await ctx.store.updateMatchMeta(ctx.matchId, {
      hostPlayerId: successor,
      // A later host who drops does not replace the first one.
      ...((meta.firstHost?.playerId ?? droppedPlayerId) === droppedPlayerId && {
        firstHost: {
          playerId: droppedPlayerId,
          ...(slotIds.length > 0 && {
            claim: {
              slotIds,
              returnBy: new Date(Date.now() + RECONNECT_GRACE_MS).toISOString(),
            },
          }),
        },
      }),
    });
  } catch {
    // Persist failed — leave host privilege where it was rather than
    // diverging the in-memory broadcast from the durable record.
    return { migrated: false };
  }

  ctx.broadcast({
    kind: 'HostMigrated',
    matchId: ctx.matchId,
    ts: nowIso(),
    previousHostPlayerId: droppedPlayerId,
    hostPlayerId: successor,
  });

  return {
    migrated: true,
    newHostPlayerId: successor,
    previousHostPlayerId: droppedPlayerId,
  };
}

/**
 * Settles the claim of a first host who has joined a running match again. In
 * a seat they lost and in time they are the host once more. Either way the
 * claim is used up. While the present host is not connected, neither the time
 * nor a used up claim matters: any playing seat of theirs is enough. Answers
 * with the current host when they came too late or the change was not stored,
 * else null.
 */
export async function returnToFirstHost(
  ctx: Omit<IHostMigrationContext, 'campaignGmHost'>,
  playerId: string,
): Promise<string | null> {
  const meta = await ctx.store.getMatchMeta(ctx.matchId);
  const { firstHost, hostPlayerId } = meta;
  const connected = ctx.connectedSince();
  const connectedAt = connected.get(playerId);
  const hostIsAway = !connected.has(hostPlayerId);
  if (
    meta.status !== 'active' ||
    firstHost?.playerId !== playerId ||
    connectedAt === undefined ||
    !(firstHost.claim || hostIsAway)
  )
    return null;
  const seats = meta.seats ?? [];
  const seated = seats.some((seat) => isClaimedSeat(seat, meta));
  const inTime =
    firstHost.claim !== undefined &&
    connectedAt <= Date.parse(firstHost.claim.returnBy);
  const returns = hostIsAway
    ? seated ||
      seats.some(
        ({ kind, occupant }) =>
          kind === 'human' && occupant?.playerId === playerId,
      )
    : seated && inTime;
  try {
    await ctx.store.updateMatchMeta(ctx.matchId, {
      firstHost: { playerId },
      ...(returns && { hostPlayerId: playerId }),
    });
  } catch {
    return hostPlayerId;
  }
  if (!returns) return seated ? hostPlayerId : null;
  ctx.broadcast({
    kind: 'HostMigrated',
    matchId: ctx.matchId,
    ts: nowIso(),
    previousHostPlayerId: hostPlayerId,
    hostPlayerId: playerId,
    reason: 'first-host-returned',
  });
  return null;
}

/**
 * Refuse D4 promotion when the dropped host is this match's campaign
 * GM. WHY: co-op GM authority must pause in place, not migrate to a
 * tactical player. No campaign id, no probe, or a false probe all
 * return null so successor promotion stays byte-identical.
 */
async function refuseIfCampaignGm(
  ctx: IHostMigrationContext,
  meta: IMatchMeta,
  droppedPlayerId: string,
): Promise<IHostMigrationResult | null> {
  const campaignId = meta.coopCampaign?.campaignId;
  if (campaignId === undefined || campaignId.length === 0) {
    return null;
  }
  if (ctx.campaignGmHost === undefined) {
    return null;
  }
  const isCampaignGm = await ctx.campaignGmHost.isCampaignGmHost({
    matchId: ctx.matchId,
    campaignId,
    playerId: droppedPlayerId,
  });
  if (!isCampaignGm) return null;
  return { migrated: false, reason: 'campaign-gm' };
}

/**
 * Pick the longest-connected surviving human seat's player id, or
 * `null` if none survive. A "surviving" seat is a `human` seat whose
 * occupant is connected and is NOT the (dropped) current host. Ranking
 * is by ascending `connectedAt` — the smallest value is the
 * longest-connected, most stable connection.
 */
function pickSuccessor(
  seats: readonly IMatchSeat[],
  currentHostPlayerId: string,
  connectedSince: ReadonlyMap<string, number>,
): string | null {
  const candidates: { playerId: string; connectedAt: number }[] = [];
  for (const seat of seats) {
    if (seat.kind !== 'human') continue;
    const playerId = seat.occupant?.playerId;
    if (!playerId) continue;
    if (playerId === currentHostPlayerId) continue;
    const connectedAt = connectedSince.get(playerId);
    if (connectedAt === undefined) continue; // not connected — skip
    candidates.push({ playerId, connectedAt });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.connectedAt - b.connectedAt);
  return itemAt(candidates, 0).playerId;
}
