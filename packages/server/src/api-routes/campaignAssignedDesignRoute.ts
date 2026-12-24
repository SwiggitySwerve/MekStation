/**
 * `GET /api/campaigns/:id/assigned-design` - one roster unit's assigned
 * design copy (preserve-design-and-campaign-unit-identity task 1.2.2).
 *
 * Query: `unitId` (required), `unitRef`, `unitSource`, `sourceVersion` -
 * the identity the caller holds for that unit - and `digest`, the copy an
 * earlier battle recorded. No other parameter is accepted, so no client
 * content can reach the answer.
 *
 * The route runs the same checks as `GET /api/campaigns/:id` (missing,
 * corrupt or invalid-authority row, then the stored-record reader gate),
 * finds the unit by its unique `unitId` on the STORED roster, and refuses
 * unless the caller's ref, source and version equal the stored unit's.
 * Only then does it read the copy, with the stored identity, in the same
 * read transaction as the roster.
 *
 * With `digest` the roster is not asked, since the unit may have been
 * refitted or sold since that battle: the answer is the design with exactly
 * that digest, or a refusal.
 *
 * Answers:
 * - 200 `{ kind: 'bound', unitSource, design, digest }` - the copy.
 * - 200 `{ kind: 'unbound' }` - the stored unit has no assignment.
 * - 4xx/5xx `{ kind: 'refused', message }` - everything else. A refusal
 *   never carries a design.
 *
 * `POST` with `{ units }`, a list of those same identities, answers them all
 * from one read of the campaign: 200 `{ designs, units }`, where `units` is in
 * the order asked. Each is the answer that unit gets alone, refusals included,
 * with its `unitId`, and `design` is a place in `designs`, which holds
 * equal designs once. Only what stops every unit is a 4xx/5xx refusal.
 *
 * Like the campaign GET, this route has no caller authentication: the
 * campaign record itself is served on the same terms. The copy can
 * outlive its library source, so campaign access includes that design.
 */

import type Database from 'better-sqlite3';
import type { NextApiRequest, NextApiResponse } from 'next';

import type {
  AssignedDesignRequest,
  AssignedDesignResult,
} from '@/types/campaign/AssignedDesign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  refuseCampaignLifecycle,
  varyByLifecycleRules,
} from '@/api-routes/campaignLifecycleGate';
import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
} from '@/api-routes/routeHelpers';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { sameAssignedDesignIdentity } from '@/types/campaign/AssignedDesign';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { logger } from '@/utils/logger';

type Refused = Extract<AssignedDesignResult, { kind: 'refused' }>;
type SharedAnswer = {
  readonly designs: readonly unknown[];
  readonly units: readonly Record<string, unknown>[];
};
type ResponseBody = AssignedDesignResult | SharedAnswer;

const QUERY_KEYS = new Set([
  'id',
  'unitId',
  'unitRef',
  'unitSource',
  'sourceVersion',
  'digest',
]);
const VERSION_PATTERN = /^[1-9][0-9]*$/;
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;

function refused(message: string): Refused {
  return { kind: 'refused', message };
}

/** The identity the caller asserts, or null for a query this route does not take. */
function parseIdentity(
  query: Readonly<Record<string, unknown>>,
): AssignedDesignRequest | null {
  if (Object.keys(query).some((key) => !QUERY_KEYS.has(key))) return null;
  const single = (key: string): string | undefined | null => {
    const value = query[key];
    if (value === undefined) return undefined;
    return typeof value === 'string' && value.length > 0 ? value : null;
  };
  const unitId = single('unitId');
  const unitRef = single('unitRef');
  const unitSource = single('unitSource');
  const version = single('sourceVersion');
  const digest = single('digest');
  if (typeof unitId !== 'string') return null;
  if (digest === null || (digest && !DIGEST_PATTERN.test(digest))) return null;
  if (unitRef === null || unitSource === null || version === null) return null;
  if (
    unitSource !== undefined &&
    unitSource !== 'canonical' &&
    unitSource !== 'custom'
  )
    return null;
  let sourceVersion: number | undefined;
  if (version !== undefined) {
    if (!VERSION_PATTERN.test(version)) return null;
    sourceVersion = Number(version);
    if (!isSavedDesignVersion(sourceVersion)) return null;
  }
  return { unitId, unitRef, unitSource, sourceVersion, digest };
}

/** Copy only the result's own fields: nothing else leaves this route. */
function project(result: AssignedDesignResult): AssignedDesignResult {
  switch (result.kind) {
    case 'bound':
      return result.unitSource === 'canonical'
        ? {
            kind: 'bound',
            unitSource: 'canonical',
            design: result.design,
            digest: result.digest,
          }
        : {
            kind: 'bound',
            unitSource: 'custom',
            design: result.design,
            digest: result.digest,
          };
    case 'unbound':
      return { kind: 'unbound' };
    default:
      return refused(result.message);
  }
}

interface IAnswer<Body = ResponseBody> {
  readonly status: number;
  readonly body: Body;
}

function respond<Body>(status: number, body: Body): IAnswer<Body> {
  return { status, body };
}

/**
 * The campaign's own checks, then `answer`, in one read snapshot, which binds
 * the stored roster to the copies it names. Null when the gate has answered.
 */
function withCampaign(
  req: NextApiRequest,
  res: NextApiResponse,
  campaignId: string,
  answer: (db: Database.Database, body: SerializedCampaign['body']) => IAnswer,
): IAnswer | null {
  const db = getSQLiteService().getDatabase();
  return db.transaction((): IAnswer | null => {
    if (findSoloWorkspace(db, campaignId))
      return respond(403, refused('Open this campaign in solo operations.'));
    const stored = readCampaign(campaignId);
    if (stored.kind === 'not_found')
      return respond(404, refused('campaign not found'));
    if (stored.kind === 'corrupt')
      return respond(500, refused('stored campaign record is corrupt'));
    if (stored.kind === 'invalid_authority')
      return respond(422, refused('stored campaign authority is invalid'));
    if (
      refuseCampaignLifecycle(req, res, {
        operation: 'read',
        bodies: [{ source: 'stored', body: stored.record.body }],
      })
    )
      return null;
    return answer(db, stored.record.body);
  })();
}

/** One unit's answer from the campaign's stored roster and its copies. */
function answerUnit(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaign['body'],
  asked: AssignedDesignRequest | null,
): IAnswer<AssignedDesignResult> {
  if (!asked) return respond(400, refused('missing or invalid unit identity'));

  if (asked.digest !== undefined) {
    const earlier = readAssignedDesign(campaignId, asked, db);
    return earlier.kind === 'bound' && earlier.digest === asked.digest
      ? respond(200, project(earlier))
      : respond(
          409,
          refused(`no design of ${asked.unitId} has the recorded digest`),
        );
  }

  const units = body.rosterProjection?.units ?? [];
  const matches = units.filter((unit) => unit.unitId === asked.unitId);
  const [unit, ...others] = matches;
  if (!unit)
    return respond(404, refused(`roster unit ${asked.unitId} not found`));
  if (others.length > 0)
    return respond(
      409,
      refused(`roster unit ${asked.unitId} is recorded more than once`),
    );
  // A built-in's roster version is a placeholder, so a caller may omit it.
  const sourceVersion =
    asked.sourceVersion ??
    (asked.unitSource === 'custom' ? undefined : unit.sourceVersion);
  if (!sameAssignedDesignIdentity(unit, { ...asked, sourceVersion }))
    return respond(
      409,
      refused(`roster unit ${asked.unitId} names a different design`),
    );

  const result = project(
    readAssignedDesign(
      campaignId,
      {
        unitId: unit.unitId,
        unitRef: unit.unitRef,
        unitSource: unit.unitSource,
        sourceVersion: unit.sourceVersion,
      },
      db,
    ),
  );
  if (result.kind === 'refused') return respond(409, result);
  if (
    result.kind === 'bound' &&
    result.unitSource !== (asked.unitSource ?? 'canonical')
  )
    return respond(
      409,
      refused(`assigned design for ${unit.unitId} has another source`),
    );
  return respond(200, result);
}

/** What a unit is told when reading it failed, whether asked for alone or not. */
function readFailed(error: unknown): IAnswer<Refused> {
  logger.error('[assigned-design] read failed', error);
  return respond(500, refused('assigned design could not be read'));
}

/** Every unit's own answer, with equal designs sent once. */
function answerUnits(
  db: Database.Database,
  campaignId: string,
  body: SerializedCampaign['body'],
  units: readonly Readonly<Record<string, unknown>>[],
): IAnswer {
  const designs: unknown[] = [];
  const places = new Map<string, number>();
  const rows = units.map((unit) => {
    const { unitId } = unit;
    let result: AssignedDesignResult;
    try {
      result = answerUnit(db, campaignId, body, parseIdentity(unit)).body;
    } catch (error) {
      result = readFailed(error).body;
    }
    if (result.kind !== 'bound') return { ...result, unitId };
    const text = JSON.stringify(result.design);
    const place = places.get(text) ?? designs.push(result.design) - 1;
    places.set(text, place);
    return { ...result, unitId, design: place };
  });
  return respond(200, { designs, units: rows });
}

/** The identities a POST lists, or null when it is not a list of objects. */
function listedUnits(body: unknown): Record<string, unknown>[] | null {
  const units = (body as { units?: unknown } | null | undefined)?.units;
  return Array.isArray(units) &&
    units.every((unit) => typeof unit === 'object' && unit !== null)
    ? units
    : null;
}

export default function handler(
  req: NextApiRequest,
  res: NextApiResponse<ResponseBody | { error: string }>,
): void {
  if (
    rejectUnexpectedMethod(req, res, ['GET', 'POST'], () =>
      refused('method not allowed'),
    )
  )
    return;
  if (!initializeApiDatabase(res)) return;
  const campaignId = rejectMissingQueryString(
    req,
    res,
    'id',
    'missing or invalid campaign id',
  );
  if (!campaignId) return;
  const listed = req.method === 'POST' ? listedUnits(req.body) : undefined;
  const asked = listed === undefined ? parseIdentity(req.query) : null;
  if (!listed && !asked) {
    res.status(400).json(refused('missing or invalid unit identity'));
    return;
  }
  // The reader gate depends on the caller's declared level.
  varyByLifecycleRules(res);
  let outcome: IAnswer | null;
  try {
    outcome = withCampaign(req, res, campaignId, (db, body) =>
      listed
        ? answerUnits(db, campaignId, body, listed)
        : answerUnit(db, campaignId, body, asked),
    );
  } catch (error) {
    outcome = readFailed(error);
  }
  if (outcome) res.status(outcome.status).json(outcome.body);
}
