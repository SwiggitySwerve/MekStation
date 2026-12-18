/**
 * The assigned campaign copies a hosted co-op mission recorded for its
 * built-ins (`meta.coopMission.assignedCatalogUnits`), read from the
 * participant match route the co-op entry already uses.
 *
 * Only identity and digest come back; each copy is then read and checked by
 * the shared recovery adapter. Anything this cannot read is `unknown`, which
 * keeps built-ins unavailable instead of letting today's catalog stand in.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-movement-intent/spec.md
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */
import { useEffect, useState } from 'react';

import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';

import type { AssignedCatalogKnowledge } from './hostedMovementCapabilities';

const UNKNOWN: AssignedCatalogKnowledge = { kind: 'unknown' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Entries only need to be addressable by unit here; the adapter refuses any
 * entry whose identity or digest does not match its slot.
 */
function isAddressableEntry(value: unknown): value is IAssignedCatalogUnit {
  return (
    isRecord(value) &&
    typeof value.sessionUnitId === 'string' &&
    typeof value.digest === 'string' &&
    isRecord(value.unit)
  );
}

export function parseCoopAssignedCatalogUnits(
  body: unknown,
): AssignedCatalogKnowledge {
  const meta = isRecord(body) ? body.meta : undefined;
  const mission = isRecord(meta) ? meta.coopMission : undefined;
  if (!isRecord(mission)) return UNKNOWN;
  const recorded = mission.assignedCatalogUnits;
  if (recorded === undefined) return { kind: 'none' };
  if (!Array.isArray(recorded) || !recorded.every(isAddressableEntry))
    return UNKNOWN;
  return { kind: 'listed', units: recorded };
}

export async function readCoopAssignedCatalogUnits(
  matchId: string,
  wireToken: string,
  fetchImpl: typeof fetch,
): Promise<AssignedCatalogKnowledge> {
  try {
    const response = await fetchImpl(
      `/api/multiplayer/matches/${encodeURIComponent(matchId)}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: { Authorization: `Bearer ${wireToken}` },
      },
    );
    if (!response.ok) return UNKNOWN;
    return parseCoopAssignedCatalogUnits(await response.json());
  } catch {
    return UNKNOWN;
  }
}

export interface IUseCoopAssignedCatalogUnitsInput {
  readonly matchId: string;
  readonly wireToken: string;
  /** Read only when a planner could use the answer. */
  readonly enabled: boolean;
  readonly fetchImpl?: typeof fetch;
}

/** Null until the list for this match and bearer has been read. */
export function useCoopAssignedCatalogUnits({
  matchId,
  wireToken,
  enabled,
  fetchImpl = (...args) => fetch(...args),
}: IUseCoopAssignedCatalogUnitsInput): AssignedCatalogKnowledge | null {
  const [answer, setAnswer] = useState<{
    readonly matchId: string;
    readonly wireToken: string;
    readonly knowledge: AssignedCatalogKnowledge;
  } | null>(null);
  const answered =
    answer !== null &&
    answer.matchId === matchId &&
    answer.wireToken === wireToken;

  useEffect(() => {
    if (!enabled || answered) return;
    let cancelled = false;
    void readCoopAssignedCatalogUnits(matchId, wireToken, fetchImpl).then(
      (knowledge) => {
        if (!cancelled) setAnswer({ matchId, wireToken, knowledge });
      },
    );
    return () => {
      cancelled = true;
    };
    // fetchImpl is a port; a new function identity is not a new question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, answered, matchId, wireToken]);

  return answered ? answer.knowledge : null;
}
