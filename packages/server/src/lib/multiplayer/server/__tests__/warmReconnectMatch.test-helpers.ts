/**
 * Seeded version-4 duel and GM rewind for the warm-reconnect suite. Not a
 * test file.
 *
 * `startRewindableDuel` builds the stock 1v1 from the public catalog,
 * saves the opening and drives both units through Movement with the
 * shared hosted turn driver, so `AdvancePhase` is legal and the opening
 * revision (Initiative) is the rewind target. `commitRewind` runs the
 * production GM rewind commit and the host's branch rebuild.
 */

import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { buildGmCombatRewindCommitDeps } from '@/api-routes/rewindCommitDeps';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { GamePhase } from '@/types/gameplay';
import { readReplayFidelityVersion } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { canAdvancePhase } from '@/utils/gameplay/gameSessionCore';

import type { DurableMatchStore } from '../DurableMatchStore';

import { commitGmCombatRewind } from '../history/GmCombatRewindCommit';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
} from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

export const WARM_RECONNECT_AT = '2026-12-18T19:00:00.000Z';
export const WARM_RECONNECT_GM = 'host';
export const WARM_RECONNECT_GUEST = 'guest';
export const WARM_RECONNECT_MATCH_ID = 'warm-reconnect-1';

const DICE_SEED = 42;
const config = { mapRadius: 5, turnLimit: 5 };

function duelMeta(guestId: string): IMatchMeta {
  return {
    unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', config.mapRadius),
    matchId: WARM_RECONNECT_MATCH_ID,
    hostPlayerId: WARM_RECONNECT_GM,
    playerIds: [WARM_RECONNECT_GM, guestId],
    sideAssignments: [
      { playerId: WARM_RECONNECT_GM, side: 'player' },
      { playerId: guestId, side: 'opponent' },
    ],
    status: 'active',
    createdAt: WARM_RECONNECT_AT,
    updatedAt: WARM_RECONNECT_AT,
    config,
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => {
      const gm = seat.slotId === 'alpha-1';
      return {
        ...seat,
        occupant: {
          playerId: gm ? WARM_RECONNECT_GM : guestId,
          displayName: gm ? 'Host' : 'Guest',
        },
        ready: true,
      };
    }),
  };
}
export const warmReconnectMeta = duelMeta(WARM_RECONNECT_GUEST);

/** Catalog reads only: any path that resolves outside public/ throws. */
function catalogOnlyFetch(): typeof fetch {
  const serve = publicCatalogFetch();
  const root = path.join(process.cwd(), 'public') + path.sep;
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input), 'http://localhost');
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!file.startsWith(root))
      throw new Error(`Non-catalog fetch ${url.pathname}`);
    return serve(url.pathname);
  }) as typeof fetch;
}

async function withCatalogFetch<T>(run: () => Promise<T>): Promise<T> {
  const realFetch = global.fetch;
  global.fetch = catalogOnlyFetch();
  try {
    return await run();
  } finally {
    global.fetch = realFetch;
  }
}

/**
 * Connect the host's seat with a socket that reads nothing. The host's orders
 * go straight to `handleIntent` here, and a seated player who is not connected
 * would pause the battle.
 */
export function seatHost(host: ServerMatchHost): void {
  host.attachSocket(
    { send: () => undefined, close: () => undefined, readyState: 1 },
    WARM_RECONNECT_GM,
  );
}

export interface IRewindableDuel {
  readonly host: ServerMatchHost;
  /** Opening revision, in Initiative; the rewind target. */
  readonly targetRevision: number;
}

const startedHosts: ServerMatchHost[] = [];

/**
 * Stops every duel's host when the file ends. A host left running finds its
 * store closed a minute later, and its retries then fail the test file that
 * Jest runs next in the same worker.
 */
afterAll(() => {
  for (const host of startedHosts.splice(0)) host.stopServing();
});

export async function startRewindableDuel(
  store: DurableMatchStore,
  journalAuthority: boolean,
  guestId = WARM_RECONNECT_GUEST,
): Promise<IRewindableDuel> {
  const meta = duelMeta(guestId);
  await store.createMatch(meta);
  const bootstrap = await withCatalogFetch(() =>
    buildMatchHostBootstrapFromMeta(meta, {
      diceSeed: DICE_SEED,
    }),
  );
  const host = ServerMatchHost.create(
    WARM_RECONNECT_MATCH_ID,
    store,
    bootstrap,
  );
  startedHosts.push(host);
  await host.whenOpeningSaved();
  expect(host.isJournalAuthorityEnabled()).toBe(journalAuthority);
  const opening = host.getSessionForTests();
  expect(opening.currentState.sequencedTurns).toBe(true);
  expect(readReplayFidelityVersion(opening.events[0].payload)).toBe(4);
  const targetRevision = opening.events.length;

  const turns = createHostedTurnDriver(WARM_RECONNECT_MATCH_ID, {
    player: WARM_RECONNECT_GM,
    opponent: guestId,
  });
  await turns.driveTo(host, 'play', GamePhase.Movement);
  await turns.step(host, 'play');
  await turns.step(host, 'play');
  expect(host.getSessionForTests().currentState.phase).toBe(GamePhase.Movement);
  expect(canAdvancePhase(host.getSessionForTests())).toBe(true);
  // Last, so that the silent seat collects no frames while the duel is set up.
  seatHost(host);
  return { host, targetRevision };
}

/** Commit a GM rewind to `targetRevision` and rebuild the live host on it. */
export async function commitRewind(
  store: DurableMatchStore,
  host: ServerMatchHost,
  targetRevision: number,
): Promise<void> {
  const db = getSQLiteService().getDatabase();
  const stream = matchStreamRef(WARM_RECONNECT_MATCH_ID);
  const branches = new SQLiteEventHistoryBranchStore(db);
  const head = readEffectiveStreamHead(db, branches, stream);
  const effective = branches.readEffectiveHead(stream);
  if (!effective) throw new Error('No effective head before rewind');
  const result = await commitGmCombatRewind(
    buildGmCombatRewindCommitDeps({
      store,
      meta: warmReconnectMeta,
      priorHeadRevision: head.revision,
      nowIso: () => WARM_RECONNECT_AT,
    }),
    {
      actorId: WARM_RECONNECT_GM,
      role: 'gm',
      gameId: WARM_RECONNECT_MATCH_ID,
      ownedStateRefs: ['game:' + WARM_RECONNECT_MATCH_ID],
    },
    {
      matchId: WARM_RECONNECT_MATCH_ID,
      targetRevision,
      expectedBranchId: head.branchId,
      expectedRevision: head.revision,
      expectedDigest: head.digest,
      expectedGeneration: effective.effectiveGeneration,
      actor: WARM_RECONNECT_GM,
      reason: 'test-only branch correction',
    },
  );
  if (result.kind !== 'committed')
    throw new Error(`Rewind refused: ${JSON.stringify(result)}`);
  await host.rebuildFromActivatedBranch({
    branchId: result.activatedBranchId,
    effectiveRevision: targetRevision,
    effectiveGeneration: result.effectiveGeneration,
  });
  // The rebuild drops a socket that declared no reader version.
  seatHost(host);
  expect(host.servedBranchId()).toBe(result.activatedBranchId);
  expect(await store.getEvents(WARM_RECONNECT_MATCH_ID)).toHaveLength(
    targetRevision,
  );
}

/** The command id an event carries in its payload, if any. */
export function intentStampOf(event: unknown): unknown {
  if (!event || typeof event !== 'object' || !('payload' in event)) return;
  const payload = event.payload;
  if (payload && typeof payload === 'object' && 'intentId' in payload)
    return payload.intentId;
  return undefined;
}
