/**
 * /api/matches/[id] item endpoint
 *
 * GET /api/matches/[id] — retrieves a stored `IPostBattleReport` by
 * id. Returns 200 on success, 404 if the row is missing, 400 if the
 * stored payload lacks a `version` field, and 400 if the version
 * doesn't match this build's `POST_BATTLE_REPORT_VERSION`.
 *
 * D-8 reader gate (row 2.1.7): returns 409 with the reload reason, and no
 * log, when the stored log's replay-fidelity version is above the
 * requester's `replayFidelityReaderMax` (absent or invalid means 1).
 *
 * Spec scenarios this satisfies:
 *  - "Unversioned report rejected on read"
 *  - "Unknown-version report rejected on read"
 *  - "Reload reads persisted report"
 *
 * @spec openspec/changes/add-victory-and-post-battle-summary/specs/after-combat-report/spec.md
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import {
  initializeApiDatabase as initMatchLogDb,
  rejectMissingQueryString as readMatchId,
} from '@/pages-modules/api/routeHelpers';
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
  if (!initMatchLogDb(res)) return;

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
