/**
 * Browser reader for one roster unit's assigned design copy
 * (preserve-design-and-campaign-unit-identity task 1.2.2).
 *
 * Browser-safe: no SQLite, no server services. It asks
 * `GET /api/campaigns/:id/assigned-design`, which checks the identity
 * against the stored roster and reads the copy. Units asked for in the same
 * turn go in one `POST` to that address, which gives each unit the answer it
 * would get alone and sends a design they share once. Every unit still gets a
 * design object of its own.
 *
 * Only an explicit `200 { kind: 'unbound' }` lets a caller fall back to
 * legacy resolution. A transport failure, a non-200 status, a body that
 * is not JSON, or any payload this client does not fully understand is a
 * refusal: a design it cannot vouch for must not stand in for the
 * assigned one.
 */

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type {
  AssignedDesignRequest,
  AssignedDesignResult,
} from '@/types/campaign/AssignedDesign';

import { matchesAssignedConstruction } from '@/lib/campaign/assignedDesignIdentity';
import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';
import { isAtHomeDoor } from '@/utils/browserPage';

function refused(message: string): AssignedDesignResult {
  return { kind: 'refused', message };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrow a 200 payload, or null. The copy must have the source asked for. */
function parseAnswer(
  payload: unknown,
  source: 'canonical' | 'custom',
  ref?: string,
): AssignedDesignResult | null {
  if (!isRecord(payload)) return null;
  if (payload.kind === 'unbound')
    return Object.keys(payload).length === 1 ? { kind: 'unbound' } : null;
  if (payload.kind !== 'bound') return null;
  const { unitSource, design, digest } = payload;
  if (unitSource !== source) return null;
  if (!ref || !isRecord(design)) return null;
  try {
    if (!matchesAssignedConstruction(ref, source, design)) return null;
  } catch {
    return null;
  }
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) return null;
  return source === 'canonical'
    ? {
        kind: 'bound',
        unitSource: source,
        design: design as IFullUnit,
        digest,
      }
    : { kind: 'bound', unitSource: source, design, digest };
}

function refusalMessage(payload: unknown, status: number): string | null {
  return isRecord(payload) &&
    payload.kind === 'refused' &&
    typeof payload.message === 'string' &&
    payload.message.length > 0 &&
    status !== 200
    ? payload.message
    : null;
}

interface IAsked {
  readonly unit: AssignedDesignRequest;
  readonly source: 'canonical' | 'custom';
}

interface IWaiting extends IAsked {
  readonly settle: (answer: AssignedDesignResult) => void;
}

/** Units asked for in this turn, by campaign, until their request is sent. */
const waiting = new Map<string, IWaiting[]>();

/** The identity the server checks, in the text form both requests send. */
function identityFields(unit: AssignedDesignRequest): Record<string, string> {
  return {
    unitId: unit.unitId,
    ...(unit.unitRef !== undefined && { unitRef: unit.unitRef }),
    ...(unit.unitSource !== undefined && { unitSource: unit.unitSource }),
    ...(unit.sourceVersion !== undefined && {
      sourceVersion: String(unit.sourceVersion),
    }),
    ...(unit.digest !== undefined && { digest: unit.digest }),
  };
}

/** Ask with one unit's query, or with a body listing several units. */
function request(
  campaignId: string,
  { query = '', body }: { readonly query?: string; readonly body?: string },
): Promise<Response> {
  return fetch(
    `/api/campaigns/${encodeURIComponent(campaignId)}/assigned-design${query}`,
    {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...lifecycleRulesRequestHeaders(),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body,
    },
  );
}

async function askAlone(
  campaignId: string,
  { unit, source }: IAsked,
): Promise<AssignedDesignResult> {
  const query = new URLSearchParams(identityFields(unit));
  let response: Response;
  try {
    response = await request(campaignId, { query: `?${query.toString()}` });
  } catch (error) {
    return refused(
      `assigned design request failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return refused(
      `assigned design response (${response.status}) was not JSON`,
    );
  }
  if (response.status !== 200)
    return refused(
      refusalMessage(payload, response.status) ??
        `assigned design request returned ${response.status}`,
    );
  return (
    parseAnswer(payload, source, unit.unitRef) ??
    refused('assigned design response was malformed')
  );
}

/** One unit's part of a shared answer, held to the same checks as its own. */
function readRow(
  row: unknown,
  designs: readonly unknown[],
  { unit, source }: IAsked,
): AssignedDesignResult {
  const malformed = refused('assigned design response was malformed');
  if (!isRecord(row) || row.unitId !== unit.unitId) return malformed;
  const { unitId: _, ...answer } = row;
  if (answer.kind === 'refused')
    return refused(
      typeof answer.message === 'string' && answer.message
        ? answer.message
        : 'assigned design was refused',
    );
  const payload =
    answer.kind === 'bound'
      ? { ...answer, design: designs[Number(answer.design)] }
      : answer;
  return parseAnswer(payload, source, unit.unitRef) ?? malformed;
}

/**
 * Every unit's answer, in order, or null when the request was cut off, the
 * server failed or found it too large, something other than this route refused
 * it, or the answer does not cover the units asked for. The route's own refusal
 * is of the campaign itself and holds for every unit.
 */
async function askTogether(
  campaignId: string,
  asked: readonly IAsked[],
): Promise<readonly AssignedDesignResult[] | null> {
  try {
    const response = await request(campaignId, {
      body: JSON.stringify({
        units: asked.map(({ unit }) => identityFields(unit)),
      }),
    });
    if (response.status >= 500 || response.status === 413) return null;
    const payload: unknown = await response.json();
    if (response.status !== 200) {
      const message = refusalMessage(payload, response.status);
      return message === null ? null : asked.map(() => refused(message));
    }
    if (!isRecord(payload)) return null;
    const { designs, units } = payload;
    if (!Array.isArray(designs) || !Array.isArray(units)) return null;
    if (units.length !== asked.length) return null;
    const answers = asked.map((one, i) => readRow(units[i], designs, one));
    const given = new Set<unknown>();
    return answers.map((answer) => {
      if (answer.kind !== 'bound') return answer;
      if (!given.has(answer.design)) {
        given.add(answer.design);
        return answer;
      }
      // Parsed JSON, so a trip through text is an exact copy.
      return { ...answer, design: JSON.parse(JSON.stringify(answer.design)) };
    });
  } catch {
    return null;
  }
}

/**
 * A shared request that failed is asked again unit by unit, so each fails
 * alone. The home door lets its guests ask only unit by unit
 * (homeDoorCampaign.ts).
 */
async function send(
  campaignId: string,
  asked: readonly IWaiting[],
): Promise<void> {
  const answers =
    asked.length > 1 && !isAtHomeDoor()
      ? await askTogether(campaignId, asked)
      : null;
  await Promise.all(
    asked.map(async (one, index) =>
      one.settle(answers?.[index] ?? (await askAlone(campaignId, one))),
    ),
  );
}

export async function fetchAssignedDesign(
  campaignId: string,
  unit: AssignedDesignRequest,
): Promise<AssignedDesignResult> {
  const source = parseRosterUnitSource(unit.unitSource);
  if (!campaignId || !unit.unitId || source.kind === 'invalid')
    return refused('assigned design request has no usable unit identity');

  return new Promise((settle) => {
    const asked: IWaiting = { unit, source: source.source, settle };
    const group = waiting.get(campaignId);
    if (group) {
      group.push(asked);
      return;
    }
    const first = [asked];
    waiting.set(campaignId, first);
    void Promise.resolve().then(() => {
      waiting.delete(campaignId);
      return send(campaignId, first);
    });
  });
}
