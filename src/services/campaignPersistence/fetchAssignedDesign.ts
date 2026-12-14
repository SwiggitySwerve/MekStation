/**
 * Browser reader for one roster unit's assigned design copy
 * (preserve-design-and-campaign-unit-identity task 1.2.2).
 *
 * Browser-safe: no SQLite, no server services. It asks
 * `GET /api/campaigns/:id/assigned-design`, which checks the identity
 * against the stored roster and reads the copy.
 *
 * Only an explicit `200 { kind: 'unbound' }` lets a caller fall back to
 * legacy resolution. A transport failure, a non-200 status, a body that
 * is not JSON, or any payload this client does not fully understand is a
 * refusal: a design it cannot vouch for must not stand in for the
 * assigned one.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type {
  AssignedDesignResult,
  AssignedDesignUnit,
} from '@/types/campaign/AssignedDesign';

import { matchesAssignedConstruction } from '@/lib/campaign/assignedDesignIdentity';
import { lifecycleRulesRequestHeaders } from '@/lib/campaign/persistence/lifecycleReaderGate';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';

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
        design: design as unknown as IFullUnit,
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

export async function fetchAssignedDesign(
  campaignId: string,
  unit: AssignedDesignUnit,
): Promise<AssignedDesignResult> {
  const source = parseRosterUnitSource(unit.unitSource);
  if (!campaignId || !unit.unitId || source.kind === 'invalid')
    return refused('assigned design request has no usable unit identity');

  const query = new URLSearchParams({ unitId: unit.unitId });
  if (unit.unitRef !== undefined) query.set('unitRef', unit.unitRef);
  if (unit.unitSource !== undefined) query.set('unitSource', unit.unitSource);
  if (unit.sourceVersion !== undefined)
    query.set('sourceVersion', String(unit.sourceVersion));

  let response: Response;
  try {
    response = await fetch(
      `/api/campaigns/${encodeURIComponent(campaignId)}/assigned-design?${query.toString()}`,
      { method: 'GET', headers: lifecycleRulesRequestHeaders() },
    );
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
    parseAnswer(payload, source.source, unit.unitRef) ??
    refused('assigned design response was malformed')
  );
}
