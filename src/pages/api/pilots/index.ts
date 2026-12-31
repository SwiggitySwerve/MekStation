/**
 * Pilots API - List and Create
 *
 * GET /api/pilots - List all pilots
 * POST /api/pilots - Create a new pilot, or with `pilots` a list of them:
 *   all or, when one is refused, none; `provisional` ones may be taken back
 *   (`services/encounter/provisionalRecords`)
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { provisionalAttempt } from '@/api-routes/provisionalAttempt';
import {
  initializeApiDatabase,
  refuseFailure,
  RequestRefusal,
  sendCaughtApiError,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { noteProvisional } from '@/services/encounter/provisionalRecords';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  getPilotService,
  IPilotOperationResult,
} from '@/services/pilots';
import {
  IPilot,
  ICreatePilotOptions,
  PilotExperienceLevel,
} from '@/types/pilot';
import { itemAt } from '@/utils/indexed';
import { isNewRecordId } from '@/utils/uuid';

// =============================================================================
// Response Types
// =============================================================================

type ListResponse = {
  pilots: readonly IPilot[];
  count: number;
};

type CreateResponse = IPilotOperationResult & {
  pilot?: IPilot;
};

/** The new pilots, in the order they were sent. */
type CreateListResponse = {
  success: true;
  pilots: readonly IPilot[];
};

// =============================================================================
// Request Types
// =============================================================================

interface CreatePilotBody {
  /** The new pilot's id, so the page can ask for them if the answer is lost. */
  id?: unknown;
  mode: 'full' | 'template' | 'random';
  // For 'full' mode
  options?: ICreatePilotOptions;
  // For 'template' mode
  template?: PilotExperienceLevel;
  // Optional reviewed skills for 'random' mode; validate the JSON shape below.
  skills?: unknown;
  // For 'template' and 'random' mode
  identity?: {
    name: string;
    callsign?: string;
    affiliation?: string;
    portrait?: string;
    background?: string;
  };
}

// =============================================================================
// Handler
// =============================================================================

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<
    ListResponse | CreateResponse | CreateListResponse | ApiErrorResponse
  >,
): Promise<void> {
  if (!initializeApiDatabase(res)) return;

  const pilotService = getPilotService();

  switch (req.method) {
    case 'GET':
      return handleGet(pilotService, req, res);
    case 'POST':
      return handlePost(pilotService, req, res);
    default:
      res.setHeader('Allow', ['GET', 'POST']);
      return res
        .status(405)
        .json({ error: `Method ${req.method} Not Allowed` });
  }
}

/**
 * GET /api/pilots - List all pilots
 */
function handleGet(
  pilotService: ReturnType<typeof getPilotService>,
  req: NextApiRequest,
  res: NextApiResponse<ListResponse | ApiErrorResponse>,
) {
  try {
    const { status } = req.query;

    let pilots: readonly IPilot[];
    if (status === 'active') {
      pilots = pilotService.listActivePilots();
    } else {
      pilots = pilotService.listPilots();
    }

    return res.status(200).json({
      pilots,
      count: pilots.length,
    });
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to list pilots');
    return;
  }
}

/**
 * POST /api/pilots - Create a new pilot or a list of them.
 *
 * A browser sends a request again by itself when its connection breaks. A page
 * makes new random ids for each request, so when all of them are stored this is
 * such a repeat: it gets the stored pilots and writes nothing. With only some
 * of them stored it is another request, which the taken id refuses whole.
 */
function handlePost(
  pilotService: ReturnType<typeof getPilotService>,
  req: NextApiRequest,
  res: NextApiResponse<CreateResponse | CreateListResponse | ApiErrorResponse>,
) {
  try {
    const { pilots, provisional, attemptId } = req.body as {
      readonly pilots?: unknown;
      readonly provisional?: unknown;
      readonly attemptId?: unknown;
    };
    const bodies = pilots === undefined ? [req.body] : pilots;
    if (!Array.isArray(bodies) || bodies.includes(null))
      return refuse('Invalid list of pilots');
    const created = getSQLiteService()
      .getDatabase()
      .transaction(() => {
        const repeated = bodies.every(
          ({ id }: CreatePilotBody) =>
            isNewRecordId('pilot', id) && getPilotRepository().exists(id),
        );
        const stored = bodies.map((body): CreateResponse => {
          const result = repeated
            ? { success: true, id: body.id }
            : createPilot(pilotService, body);
          return {
            ...result,
            pilot: pilotService.getPilot(result.id) ?? undefined,
          };
        });
        if (provisional === true && !repeated)
          noteProvisional(
            'pilot',
            stored.flatMap(({ id }) => id ?? []),
            provisionalAttempt(attemptId),
          );
        return stored;
      })
      .immediate();
    return res.status(201).json(
      pilots === undefined
        ? itemAt(created, 0)
        : {
            success: true,
            pilots: created.flatMap((one) => one.pilot ?? []),
          },
    );
  } catch (error) {
    sendCaughtApiError(res, error, CREATE_FAILED);
    return;
  }
}

const CREATE_FAILED = 'Failed to create pilot';

function refuse(error: string): never {
  throw new RequestRefusal(400, { error });
}

/** Stores the pilot of one request body; throws a `RequestRefusal`. */
function createPilot(
  pilotService: ReturnType<typeof getPilotService>,
  body: CreatePilotBody,
): IPilotOperationResult & { readonly id: string } {
  if (!body.mode)
    return refuse('Missing required field: mode (full | template | random)');

  const { id } = body;
  if (id !== undefined && !isNewRecordId('pilot', id))
    return refuse('Invalid pilot id');

  let result: IPilotOperationResult;

  switch (body.mode) {
    case 'full':
      if (!body.options)
        return refuse('Missing required field: options (for full mode)');
      result = pilotService.createPilot(body.options, id);
      break;

    case 'template':
      if (!body.template || !body.identity)
        return refuse(
          'Missing required fields: template, identity (for template mode)',
        );
      result = pilotService.createFromTemplate(
        body.template,
        body.identity,
        id,
      );
      break;

    case 'random': {
      if (!body.identity)
        return refuse('Missing required field: identity (for random mode)');
      let skills: { gunnery: number; piloting: number } | undefined;
      if (body.skills !== undefined) {
        const given = body.skills;
        if (
          typeof given !== 'object' ||
          given === null ||
          !('gunnery' in given) ||
          typeof given.gunnery !== 'number' ||
          !('piloting' in given) ||
          typeof given.piloting !== 'number'
        )
          return refuse(
            'Invalid skills: expected numeric gunnery and piloting',
          );
        skills = { gunnery: given.gunnery, piloting: given.piloting };
      }
      result = pilotService.createRandom(body.identity, undefined, skills, id);
      break;
    }

    default:
      return refuse(
        `Invalid mode: ${body.mode}. Must be full, template, or random`,
      );
  }

  refuseFailure(result, CREATE_FAILED);
  if (!result.id) return refuse(CREATE_FAILED);
  return { ...result, id: result.id };
}
