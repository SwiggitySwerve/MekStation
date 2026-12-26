/**
 * Who would see a rewind, and what the players of each side would remember.
 *
 * In an open battle every viewer reads the same history, so the comparison is
 * left to `combatViewerProbe`. In a battle with hidden information each side
 * and the watchers have a view of their own. Those are the views the match host
 * sends: the same fold over the same record. Folding a long battle takes
 * seconds, so it is done here, before the synchronous comparison, in slices
 * that let the server answer others in between.
 */
import { setImmediate as othersFirst } from 'node:timers/promises';

import type { IEventHistoryStreamRef } from '@/lib/events/journal/EventHistoryBranchContract';
import type { IBranchSegmentReader } from '@/lib/events/journal/EventHistoryBranchResolver';
import type { IProjectableBranchEvent } from '@/lib/events/journal/EventHistoryCandidateVerification';
import type { IViewerProjectionProbe } from '@/lib/events/journal/EventHistoryImpactDerivation';
import type { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { ISideLearned } from '@/types/gameplay/FogRewind';
import type { FogAudience } from '@/types/gameplay/FogView';
import type {
  IGameEvent,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  foldKnowledge,
  type IFoldedKnowledge,
} from '@/lib/battle-session/fogView/rewindKnowledge';
import { EventHistoryBranchError } from '@/lib/events/journal/EventHistoryBranchContract';
import {
  materializeBranchPath,
  resolveBranchPath,
} from '@/lib/events/journal/EventHistoryBranchResolver';
import { combatViewerProbe } from '@/lib/multiplayer/server/projection/combatViewerProbe';

import { fogAccess, type FogAccess } from '../fogFrames';

/** The state a filter for hidden information would read; nothing is filtered. */
const NO_STATE = Object.freeze({}) as IGameState;

/** How long the folding may keep the server from answering others. */
const SLICE_MS = 20;

const PLAYER = 'player:';

/** Every viewer the probe can be asked about: the host, then each player. */
export function viewerIdsFor(
  meta: Pick<IMatchMeta, 'playerIds'>,
): readonly string[] {
  return ['gm', ...meta.playerIds.map((playerId) => `${PLAYER}${playerId}`)];
}

/** What the viewer is sent while the match runs. */
const accessOf = (meta: IMatchMeta, viewerId: string): FogAccess =>
  viewerId === 'gm'
    ? fogAccess(meta, { principalId: meta.hostPlayerId, role: 'gm' })
    : fogAccess(meta, {
        principalId: viewerId.slice(PLAYER.length),
        role: 'player',
      });

/** The probe for viewers who read the whole record. */
export function openViewerProbe(meta: IMatchMeta): IViewerProjectionProbe {
  return combatViewerProbe({
    state: NO_STATE,
    audience: {
      gmPlayerId: meta.hostPlayerId,
      playerIds: meta.playerIds,
      config: { fogOfWar: false },
      sideAssignments: meta.sideAssignments,
    },
  });
}

/** Runs the fold to its end, pausing after every slice of work. */
async function inSlices<T>(work: Generator<undefined, T>): Promise<T> {
  let since = performance.now();
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
    if (performance.now() - since < SLICE_MS) continue;
    await othersFirst();
    since = performance.now();
  }
}

export interface IRewindViewers {
  readonly probe: IViewerProjectionProbe;
  /**
   * For the game master of a battle with hidden information: each side that a
   * player holds and that learned something after the target.
   */
  readonly learned?: readonly ISideLearned[];
}

interface IRewindViewersInput {
  readonly meta: IMatchMeta;
  readonly branches: SQLiteEventHistoryBranchStore;
  readonly reader: IBranchSegmentReader<IProjectableBranchEvent>;
  readonly stream: IEventHistoryStreamRef;
  /** The served head; null when nothing is recorded yet. */
  readonly head: {
    readonly branchId: string;
    readonly revision: number;
  } | null;
  readonly targetRevision: number;
}

/**
 * The probe for a rewind of this match to `targetRevision`. It answers for the
 * history up to `head` and for every earlier part of it, and refuses any other.
 */
export async function rewindViewers({
  meta,
  branches,
  reader,
  stream,
  head,
  targetRevision,
}: IRewindViewersInput): Promise<IRewindViewers> {
  const open = openViewerProbe(meta);
  if (meta.config.fogOfWar !== true) return { probe: open };

  const history = head
    ? await materializeBranchPath(
        reader,
        resolveBranchPath(branches, stream, head.branchId, head.revision),
      )
    : [];
  const events = history.map(({ payload }) => payload as IGameEvent);
  const folds = new Map<FogAudience, IFoldedKnowledge>();
  for (const viewerId of viewerIdsFor(meta)) {
    const access = accessOf(meta, viewerId);
    if (access === 'all' || folds.has(access)) continue;
    // Revision N is the event numbered N - 1.
    const fold = foldKnowledge(access, events, targetRevision - 1);
    folds.set(access, await inSlices(fold));
  }

  const digest: IViewerProjectionProbe['digest'] = (viewerId, asked) => {
    const access = accessOf(meta, viewerId);
    if (access === 'all') return open.digest(viewerId, asked);
    const last = asked.length - 1;
    if (last >= 0 && asked[last]?.eventDigest !== history[last]?.eventDigest)
      throw new EventHistoryBranchError(
        'branch-integrity',
        'The history to compare is not part of the one that was folded',
      );
    // Both histories begin alike, so one that got further has more frames.
    return `${access}:${folds.get(access)?.frames[last] ?? 0}`;
  };
  return {
    probe: { digest },
    learned: [...folds.values()].flatMap(({ learned }) =>
      learned && (learned.units.length > 0 || learned.secrets.length > 0)
        ? [learned]
        : [],
    ),
  };
}
