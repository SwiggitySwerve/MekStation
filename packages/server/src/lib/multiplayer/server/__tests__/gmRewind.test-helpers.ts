import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';

import { buildGmCombatRewindCommitDeps } from '@/api-routes/rewindCommitDeps';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import type { ServerMatchHost } from '../ServerMatchHost';

import { commitGmCombatRewind } from '../history/GmCombatRewindCommit';
import { matchStreamRef } from '../history/GmCombatRewindPreview';

/**
 * The GM rewinds a match to `targetRevision` and its host rebuilds from the
 * branch that rewind activates. Throws when the rewind is refused.
 */
export async function rewindMatch(options: {
  readonly store: IMatchStore;
  readonly host: ServerMatchHost;
  readonly matchId: string;
  readonly targetRevision: number;
  readonly nowIso: () => string;
}): Promise<void> {
  const { store, host, matchId, targetRevision, nowIso } = options;
  const db = getSQLiteService().getDatabase();
  const branches = new SQLiteEventHistoryBranchStore(db);
  const stream = matchStreamRef(matchId);
  const head = readEffectiveStreamHead(db, branches, stream);
  const meta = await store.getMatchMeta(matchId);
  const result = await commitGmCombatRewind(
    buildGmCombatRewindCommitDeps({
      store,
      meta,
      priorHeadRevision: head.revision,
      nowIso,
    }),
    {
      actorId: meta.hostPlayerId,
      role: 'gm',
      gameId: matchId,
      ownedStateRefs: [`game:${matchId}`],
    },
    {
      matchId,
      targetRevision,
      expectedBranchId: head.branchId,
      expectedRevision: head.revision,
      expectedDigest: head.digest,
      expectedGeneration:
        branches.readEffectiveHead(stream)?.effectiveGeneration ?? 0,
      actor: meta.hostPlayerId,
      reason: 'authorized combat rewind',
    },
  );
  if (result.kind !== 'committed')
    throw new Error(`rewind refused: ${JSON.stringify(result)}`);
  await host.rebuildFromActivatedBranch({
    branchId: result.activatedBranchId,
    effectiveRevision: targetRevision,
    effectiveGeneration: result.effectiveGeneration,
  });
}
