/**
 * `GET /api/matches/:id/export` — one seated viewer's history snapshot.
 *
 * The answer is the service export plus `lineage`. `timelineDigest` covers the
 * projected timeline, so a client can prove export and timeline agree.
 * includePrivate is not accepted here: it would turn this route into an
 * authorization oracle if a player could toggle it.
 *
 * streamId is the URL match id. A caller-supplied streamId would let
 * the request name a foreign stream after the token had already been
 * bound to this match.
 *
 * Not replay-fidelity gated (row 2.1.7): it serves projected history
 * facts, not the event log, and no client folds it into game state.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IViewerHistoryLineage } from '@/lib/multiplayer/server/history/ViewerHistoryLineage';
import type { IViewerHistoryExport } from '@/lib/multiplayer/server/history/ViewerHistoryTypes';

import {
  createViewerHistoryService,
  prepareMatchHistoryGet,
  readMatchHistoryLineage,
  rejectInvalidStreamType,
  rejectMatchHistoryFailure,
} from '@/api-routes/matchHistoryViewerChain';

export type IMatchHistoryExportBody = IViewerHistoryExport & {
  readonly lineage: IViewerHistoryLineage;
};

type ResponseBody = IMatchHistoryExportBody | { readonly error: string };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ResponseBody>,
): Promise<void> {
  const caller = await prepareMatchHistoryGet(req, res);
  if (!caller) return;

  const streamType = rejectInvalidStreamType(req, res);
  if (!streamType) return;

  try {
    const body = await createViewerHistoryService().exportForViewer(
      caller.playerId,
      caller.matchId,
      { streamType, streamId: caller.matchId },
    );
    // Same streamType the export already authorized, so timeline and
    // export lineage compare as the same object for one viewer.
    const lineage = await readMatchHistoryLineage(caller, streamType);
    res.status(200).json({ ...body, lineage });
  } catch (error) {
    rejectMatchHistoryFailure(res, error, 'failed to export match history');
  }
}
