/**
 * Resolve both force references once. Return the rows used for the
 * encounter summary so the same read can also verify a deployment.
 */
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';

import { logger } from '@/utils/logger';

import { getForceRepository } from '../forces/ForceRepository';

/** The two force rows and the summary derived from exactly those rows. */
export interface IEncounterWithForces {
  readonly encounter: IEncounter;
  readonly playerForce: IForce | null;
  readonly opponentForce: IForce | null;
}

/** Missing IDs stay absent. A dangling ID clears its slot and warns
 * once per encounter, force and side until the service is reset. */
export function hydrateEncounter(
  encounter: IEncounter,
  getForce: (id: string) => IForce | null = getForceRepository().getForceById,
): IEncounterWithForces {
  function resolve(
    reference: IEncounter['playerForce'],
    side: 'player' | 'opponent',
  ) {
    if (!reference?.forceId) return { reference, force: null };
    const force = getForce(reference.forceId);
    if (!force) {
      warnOrphanedForceRef(encounter.id, reference.forceId, side);
      return { reference: null, force: null };
    }
    return {
      force,
      reference: {
        forceId: force.id,
        forceName: force.name,
        totalBV: force.stats.totalBV,
        unitCount: force.stats.assignedUnits,
      },
    };
  }
  const player = resolve(encounter.playerForce, 'player');
  const opponent = resolve(encounter.opponentForce, 'opponent');
  return {
    encounter: {
      ...encounter,
      playerForce: player.reference,
      opponentForce: opponent.reference,
    },
    playerForce: player.force,
    opponentForce: opponent.force,
  };
}

/** A list's encounters. Many share a force, so each force is read once. */
export function hydrateEncounters(
  encounters: readonly IEncounter[],
): IEncounter[] {
  const forces = getForceRepository().getForcesByIds(
    encounters.flatMap(({ playerForce, opponentForce }) =>
      [playerForce?.forceId, opponentForce?.forceId].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  );
  return encounters.map(
    (encounter) =>
      hydrateEncounter(encounter, (id) => forces.get(id) ?? null).encounter,
  );
}

const orphanWarnSeen = new Set<string>();

function warnOrphanedForceRef(
  encounterId: string,
  forceId: string,
  side: 'player' | 'opponent',
): void {
  const key = `${encounterId}:${forceId}:${side}`;
  if (orphanWarnSeen.has(key)) return;
  orphanWarnSeen.add(key);
  logger.warn('[encounter] orphaned force reference', {
    encounterId,
    forceId,
    side,
  });
}

export function resetOrphanWarnDedup(): void {
  orphanWarnSeen.clear();
}
