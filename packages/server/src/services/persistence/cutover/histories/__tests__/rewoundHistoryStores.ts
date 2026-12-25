/**
 * A hosted match rewound by the production transaction, on copies of the
 * history inspection stores. The live match's recorded events are played
 * into a new match the way a live host stores them: the opening through
 * the create path's journal seed, then one command batch per command with
 * its real post-state digest, mirrored into the campaign journal. The GM
 * rewind is then committed by `commitGmCombatRewind` with the route's own
 * deps, and the stored tail is cut the way a restart cuts it
 * (`tryFoldActivatedRewindBranch`). A continued match then commits one
 * engine initiative roll on the candidate. Nothing else is authored.
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */
import { copyFileSync } from 'node:fs';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent } from '@/types/gameplay';

import {
  buildGmCombatRewindCommitDeps,
  REWIND_COMMIT_REASON,
} from '@/api-routes/rewindCommitDeps';
import { readEffectiveRevision } from '@/api-routes/rewindPreviewRouteSupport';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { commitGmCombatRewind } from '@/lib/multiplayer/server/history/GmCombatRewindCommit';
import { matchStreamRef } from '@/lib/multiplayer/server/history/GmCombatRewindPreview';
import { splitsAnOrder } from '@/lib/multiplayer/server/history/gmRewindPoints';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { digestCommandPostState } from '@/lib/multiplayer/server/ServerMatchHostDecision';
import { tryFoldActivatedRewindBranch } from '@/lib/multiplayer/server/ServerMatchHostRewindRebuild';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { GameEventType } from '@/types/gameplay';
import { advancePhase, rollInitiative } from '@/utils/gameplay/gameSessionCore';
import { opposingSide } from '@/utils/gameplay/morale/moraleShift';
import {
  chooseFirstMover,
  pendingInitiativeWinner,
} from '@/utils/gameplay/turnSequence';

import { AT, type IHistoryStorePaths } from './historyStores';

export const HOSTED_REWOUND = 'hosted-rewound';
const HOST = 'p1';

function rekey(
  events: readonly IGameEvent[],
  from: string,
  to: string,
): IGameEvent[] {
  return JSON.parse(JSON.stringify(events).split(from).join(to));
}

function meta(matchId: string): IMatchMeta {
  return {
    matchId,
    hostPlayerId: HOST,
    playerIds: [HOST, 'p2'],
    sideAssignments: [
      { playerId: HOST, side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 8, turnLimit: 20 },
  } as IMatchMeta;
}

export interface IRewoundScenario {
  /**
   * Where the production rewind stops: committed only (a crash before the
   * rebuild), its tail cut, or cut and then played on.
   */
  readonly stage: 'committed' | 'folded' | 'continued';
  /** Revision the rewind keeps (events with sequence below it). */
  readonly targetRevision: number;
  /**
   * The first rewind's target lies inside a command. The commit now refuses
   * that, so the order check answers no for that one commit, to store the
   * rows such a rewind leaves behind. The test file must mock
   * `gmRewindPoints` with a `splitsAnOrder` jest.fn.
   */
  readonly insideOrder?: true;
  /**
   * A second rewind of the first one's branch (stage `continued` only).
   * One more command (`after-rewind-advance`, a phase change) is played
   * on that branch, then the second rewind takes it back to the end of
   * `after-rewind`, a command boundary, and its tail is cut. `continued`
   * then plays one command (`after-second-rewind`) on the new branch.
   */
  readonly again?: 'folded' | 'continued';
}

export interface IRewoundStores {
  readonly campaignPath: string;
  readonly matchPath: string;
  readonly matchId: string;
  /** Every event played before the rewind, in order. */
  readonly played: readonly IGameEvent[];
  /** The effective (latest) rewind's branch and generation. */
  readonly branchId: string;
  readonly effectiveGeneration: number;
  /** Each committed rewind's activated branch, oldest first. */
  readonly rewoundBranchIds: readonly string[];
  /** Events the folds moved aside, counted over every rewind. */
  readonly cutEventCount: number;
}

/** Version 4 rolls first, then records the winner's choice and enters Movement. */
function commandBatches(events: readonly IGameEvent[]): IGameEvent[][] {
  const [roll, choice, advance] = events;
  if (
    events.length !== 3 ||
    roll.type !== GameEventType.InitiativeRolled ||
    choice.type !== GameEventType.InitiativeOrderSet ||
    advance.type !== GameEventType.PhaseChanged
  )
    throw new Error(
      'Expected a roll followed by a first-mover choice and phase change',
    );
  return [[roll], [choice, advance]];
}

/**
 * Copies `paths` into `dir`, then plays, mirrors and rewinds a new match
 * on those copies through the production owners. The global SQLite
 * service is left reset.
 */
export async function buildRewoundStores(
  paths: IHistoryStorePaths,
  liveEvents: readonly IGameEvent[],
  liveMatchId: string,
  dir: string,
  scenario: IRewoundScenario,
): Promise<IRewoundStores> {
  const campaignPath = path.join(dir, 'campaign.db');
  const matchPath = path.join(dir, 'matches.db');
  copyFileSync(paths.campaignPath, campaignPath);
  copyFileSync(paths.matchPath, matchPath);

  const matchId = HOSTED_REWOUND;
  const played = rekey(liveEvents, liveMatchId, matchId);
  const openingLength =
    played.findIndex((event) => event.type === GameEventType.GameStarted) + 1;
  const opening = played.slice(0, openingLength);

  resetSQLiteService();
  getSQLiteService({ path: campaignPath }).initialize();
  const db = getSQLiteService().getDatabase();
  const store = new DurableMatchStore({
    path: matchPath,
    capabilityDb: () => getSQLiteService().getDatabase(),
  });
  _setCombatJournalAuthorityModeForTests('enabled');
  try {
    await store.createMatch(meta(matchId));
    for (const event of opening) await store.appendEvent(matchId, event);
    await store.seedJournalFromInitialEvents(matchId, opening);
    let next = openingLength;
    let index = 0;
    for (const batch of commandBatches(played.slice(openingLength))) {
      index += 1;
      const through = played.slice(0, next + batch.length);
      const committed = await store.appendCommandBatch(matchId, {
        commandId: `command-${index}`,
        actorId: HOST,
        expectedRevision: next,
        events: batch,
        expectedPostStateDigest: digestCommandPostState(
          foldMatchSession(matchId, through),
        ),
      });
      if (committed.kind !== 'committed')
        throw new Error(`command-${index}: ${JSON.stringify(committed)}`);
      next += batch.length;
    }

    const stream = matchStreamRef(matchId);
    const branches = new SQLiteEventHistoryBranchStore(db);
    const head = readEffectiveStreamHead(db, branches, stream);
    if (head.revision !== played.length)
      throw new Error(`journal head ${head.revision} != ${played.length}`);

    /** The route's commit of a rewind of the effective head. */
    const rewind = async (targetRevision: number) => {
      const current = readEffectiveStreamHead(db, branches, stream);
      const result = await commitGmCombatRewind(
        buildGmCombatRewindCommitDeps({
          store,
          meta: meta(matchId),
          priorHeadRevision: readEffectiveRevision(stream, current.branchId),
          nowIso: () => AT,
        }),
        {
          actorId: HOST,
          role: 'gm',
          gameId: matchId,
          ownedStateRefs: [`game:${matchId}`],
        },
        {
          matchId,
          targetRevision,
          expectedBranchId: current.branchId,
          expectedRevision: current.revision,
          expectedDigest: current.digest,
          expectedGeneration:
            branches.requireEffectiveHead(stream).effectiveGeneration,
          actor: HOST,
          reason: REWIND_COMMIT_REASON,
        },
      );
      if (result.kind !== 'committed')
        throw new Error(`rewind refused: ${JSON.stringify(result)}`);
      return result;
    };

    /** The boot fold, which cuts the store tail; returns the cut size. */
    const fold = async (branchId: string): Promise<number> => {
      const before = (await store.getEvents(matchId, 0)).length;
      const folded = await tryFoldActivatedRewindBranch(store, matchId);
      if (folded?.branchId !== branchId)
        throw new Error('boot fold did not serve the activated branch');
      return before - (await store.getEvents(matchId, 0)).length;
    };

    /** One command on the effective branch, built by the engine. */
    const play = async (
      commandId: string,
      next: (kept: readonly IGameEvent[]) => IGameEvent[],
    ): Promise<void> => {
      const kept = await store.getEvents(matchId, 0);
      const all = next(kept);
      const committed = await store.appendCommandBatch(matchId, {
        commandId,
        actorId: HOST,
        expectedRevision: kept.length,
        events: all.slice(kept.length),
        expectedPostStateDigest: digestCommandPostState(
          foldMatchSession(matchId, all),
        ),
      });
      if (committed.kind !== 'committed')
        throw new Error(`${commandId}: ${JSON.stringify(committed)}`);
    };
    const advance = (kept: readonly IGameEvent[]) => {
      const session = foldMatchSession(matchId, kept);
      const winner = pendingInitiativeWinner(session);
      if (!winner) throw new Error('Expected a pending initiative choice');
      return advancePhase(
        chooseFirstMover(session, winner, opposingSide(winner)),
      ).events as IGameEvent[];
    };

    if (scenario.insideOrder)
      jest.mocked(splitsAnOrder).mockReturnValueOnce(false);
    const result = await rewind(scenario.targetRevision);
    let cutEventCount = 0;
    if (scenario.stage !== 'committed')
      cutEventCount += await fold(result.activatedBranchId);
    if (scenario.stage === 'continued') {
      // Rolls unlike the cut ones (9 and 5), so the candidate's own
      // events differ from the tail it replaced.
      const dice = [1, 1, 6, 6];
      let die = 0;
      await play(
        'after-rewind',
        (kept) =>
          rollInitiative(
            foldMatchSession(matchId, kept),
            undefined,
            () => dice[die++ % dice.length],
          ).events as IGameEvent[],
      );
    }
    let latest = result;
    if (scenario.again !== undefined) {
      if (scenario.stage !== 'continued')
        throw new Error('a second rewind needs play on the first branch');
      const boundary = (await store.getEvents(matchId, 0)).length;
      await play('after-rewind-advance', advance);
      latest = await rewind(boundary);
      if (latest.priorBranchId !== result.activatedBranchId)
        throw new Error('the second rewind did not replace the first branch');
      cutEventCount += await fold(latest.activatedBranchId);
      if (scenario.again === 'continued')
        await play('after-second-rewind', advance);
    }
    return {
      campaignPath,
      matchPath,
      matchId,
      played,
      branchId: latest.activatedBranchId,
      effectiveGeneration: latest.effectiveGeneration,
      rewoundBranchIds:
        latest === result
          ? [result.activatedBranchId]
          : [result.activatedBranchId, latest.activatedBranchId],
      cutEventCount,
    };
  } finally {
    _setCombatJournalAuthorityModeForTests(null);
    store.close();
    resetSQLiteService();
  }
}
