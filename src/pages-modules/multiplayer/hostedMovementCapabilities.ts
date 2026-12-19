/**
 * Equipment and movement capability for the hosted battle, derived in
 * the browser from the opening roster the viewer already holds.
 *
 * The hosted wire does not carry capability, so this rebuilds it with the
 * host's own rules: `deriveAdaptedUnitsFromSession` (the recovery adapter,
 * which prefers a recorded custom snapshot or an assigned campaign copy and
 * never reads today's catalog in their place) and `projectAdaptedUnits`
 * (the one owner of capability projection). Each of the viewer's units is
 * adapted on its own, so one unit's missing data leaves only that unit
 * without a capability; the planner then shows its unavailable fallback.
 * Runtime effects (damage, heat, prone) are applied later by the planner.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-movement-intent/spec.md
 */
import type { NetworkedMovementCapabilities } from '@/components/multiplayer/NetworkedGameSurface.movementPlan';
import type { IAdaptedUnit } from '@/engine/types';
import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';
import type {
  GameSide,
  IGameSession,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import { isCustomCombatReference } from '@/types/contracts/CustomCombatSnapshot';
import { projectAdaptedUnits } from '@/utils/gameplay/adaptedUnitProjection';
import { logger } from '@/utils/logger';

/**
 * What the viewer knows about assigned campaign copies. `none`: the match
 * recorded no assignments, so the host adapts built-ins from the catalog
 * too. `unknown`: a list may exist but could not be read, so built-ins stay
 * unavailable rather than risk standing in for an assigned copy.
 */
export type AssignedCatalogKnowledge =
  | { readonly kind: 'none' }
  | { readonly kind: 'listed'; readonly units: readonly IAssignedCatalogUnit[] }
  | { readonly kind: 'unknown' };

export const NO_ASSIGNED_CATALOG_UNITS: AssignedCatalogKnowledge =
  Object.freeze({ kind: 'none' });

/** The shape of `deriveAdaptedUnitsFromSession`, injectable for tests. */
export type DeriveAdaptedUnits = (
  session: IGameSession,
  readCustom: (id: string) => unknown,
  assignments: readonly IAssignedCatalogUnit[] | undefined,
) => Promise<readonly IAdaptedUnit[]>;

export interface IHostedMovementPorts {
  readonly deriveAdaptedUnits: DeriveAdaptedUnits;
}

/** Loaded on demand so the adapters stay out of the lobby's first bundle. */
export const DEFAULT_HOSTED_MOVEMENT_PORTS: IHostedMovementPorts = {
  deriveAdaptedUnits: async (session, readCustom, assignments) => {
    const { deriveAdaptedUnitsFromSession } =
      await import('@/engine/InteractiveSession.recovery');
    return deriveAdaptedUnitsFromSession(session, readCustom, assignments);
  },
};

/**
 * A live library read would stand in for construction the viewer was not
 * given (a redacted or unrecorded custom unit), so every one is refused.
 */
const refuseLiveCustomRead = (): null => null;

/** The viewer's own opening units in an alternating battle; else none. */
export function hostedOpeningUnits(
  session: IGameSession,
  viewer: GameSide | null,
): readonly IGameUnit[] {
  if (!viewer || !session.currentState.sequencedTurns) return [];
  return session.units.filter((entry) => entry.side === viewer);
}

/**
 * The assigned copies to adapt this unit from, `undefined` for none, or
 * `null` when the unit must stay unavailable.
 */
function assignmentsFor(
  unit: IGameUnit,
  assigned: AssignedCatalogKnowledge,
): readonly IAssignedCatalogUnit[] | undefined | null {
  const recorded = unit.customUnitDefinition !== undefined;
  if (!recorded && isCustomCombatReference(unit.unitRef)) return null;
  if (assigned.kind === 'listed') {
    const own = assigned.units.filter(
      (entry) => entry.sessionUnitId === unit.id,
    );
    return own.length > 0 ? own : undefined;
  }
  if (assigned.kind === 'unknown' && !recorded) return null;
  return undefined;
}

async function profileFor(
  session: IGameSession,
  unit: IGameUnit,
  assigned: AssignedCatalogKnowledge,
  ports: IHostedMovementPorts,
): Promise<IAdaptedUnit | null> {
  const assignments = assignmentsFor(unit, assigned);
  if (assignments === null) return null;
  try {
    const adapted = await ports.deriveAdaptedUnits(
      { ...session, units: [unit] },
      refuseLiveCustomRead,
      assignments,
    );
    return adapted.find((entry) => entry.id === unit.id) ?? null;
  } catch (error) {
    logger.debug(
      `[hostedMovementCapabilities] no capability for unit '${unit.id}':`,
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}

export interface IHostedBattleRoster {
  readonly playerAdapted: readonly IAdaptedUnit[];
  readonly capabilities: NetworkedMovementCapabilities;
}

/** Resolve each known design once for movement, equipment and shot forecasts. */
export async function deriveHostedBattleRoster(
  session: IGameSession,
  viewer: GameSide | null,
  assigned: AssignedCatalogKnowledge,
  ports: IHostedMovementPorts = DEFAULT_HOSTED_MOVEMENT_PORTS,
): Promise<IHostedBattleRoster> {
  const units = hostedOpeningUnits(session, viewer);
  const derived = await Promise.all(
    units.map((entry) => profileFor(session, entry, assigned, ports)),
  );
  const playerAdapted = derived.filter(
    (unit): unit is IAdaptedUnit => unit !== null,
  );
  return {
    playerAdapted,
    capabilities: projectAdaptedUnits(playerAdapted).movementByUnit,
  };
}

export async function deriveHostedMovementCapabilities(
  ...args: Parameters<typeof deriveHostedBattleRoster>
): Promise<NetworkedMovementCapabilities> {
  return (await deriveHostedBattleRoster(...args)).capabilities;
}

/**
 * Everything the derivation reads, as one string: a new mirror object with
 * the same opening keeps the same key, so it neither re-derives nor hands
 * the planner a new map. Null when there is nothing to derive.
 */
export function hostedMovementOpeningKey(
  session: IGameSession,
  viewer: GameSide | null,
  assigned: AssignedCatalogKnowledge,
): string | null {
  const units = hostedOpeningUnits(session, viewer);
  if (units.length === 0) return null;
  return JSON.stringify([
    session.id,
    session.config.campaignId ?? null,
    viewer,
    assigned,
    units.map((entry) => [
      entry.id,
      entry.unitRef,
      entry.customUnitDefinition ?? null,
    ]),
  ]);
}
