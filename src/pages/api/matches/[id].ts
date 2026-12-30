/**
 * /api/matches/[id] item endpoint
 *
 * GET /api/matches/[id] — retrieves a stored `IPostBattleReport` by
 * id. Returns 200 on success, 404 if the row is missing, 400 if the
 * stored payload lacks a `version` field, and 400 if the version
 * doesn't match this build's `POST_BATTLE_REPORT_VERSION`.
 *
 * A stored log whose replay-fidelity version is above the requester's
 * `replayFidelityReaderMax` (absent or invalid means 1) returns 409 with the
 * reload reason and no log.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { initializeRouteDatabase } from '@/api-routes/routeHelpers.database';
import { rejectMissingQueryString as readMatchId } from '@/api-routes/routeHelpers.http';
import { readMatchLog } from '@/services/matchLog/MatchLogService';
import {
  isReplayLogAboveReaderMax,
  parseReplayFidelityReaderMax,
  REPLAY_FIDELITY_READER_MAX_PARAM,
  REPLAY_FIDELITY_RELOAD_REASON,
} from '@/types/gameplay/ReplayFidelityVersion';
import { POST_BATTLE_REPORT_VERSION } from '@/utils/gameplay/postBattleReport';

type ErrorResponse = { error: string };

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<IPostBattleReport | ErrorResponse>,
): Promise<void> {
  if (!initializeRouteDatabase(res)) return;

  const id = readMatchId(req, res, 'id', 'missing or invalid match id');
  if (!id) return;

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  const result = readMatchLog(id);
  switch (result.kind) {
    case 'ok':
      if (
        isReplayLogAboveReaderMax(
          result.report.log,
          parseReplayFidelityReaderMax(
            req.query[REPLAY_FIDELITY_READER_MAX_PARAM],
          ),
        )
      ) {
        res.status(409).json({ error: REPLAY_FIDELITY_RELOAD_REASON });
        return;
      }
      res.status(200).json(result.report);
      return;
    case 'not_found':
      res.status(404).json({ error: 'not found' });
      return;
    case 'unversioned':
      res.status(400).json({ error: 'unversioned report' });
      return;
    case 'unsupported_version':
      res.status(400).json({
        error: `unsupported report version ${result.version}, this build supports ${POST_BATTLE_REPORT_VERSION}`,
      });
      return;
  }
}
