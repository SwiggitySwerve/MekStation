import type {
  CombatLineOfSightBlockerKind,
  ICombatLineOfSightBlocker,
  IGameSession,
  IGameState,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';
import type { classifyLOS } from '@/utils/overlays/losClassifier';

import { lineOfSightBlockedDetails } from './combatProjection.targeting';
import {
  calculateOccupiedLOS,
  resolveOccupiedLineOfSightContext,
  type IOccupiedLineOfSightContext,
} from './lineOfSight.occupied';

export type ICombatLineOfSightContext = IOccupiedLineOfSightContext;

export interface ICombatLineOfSightContextInput {
  readonly grid: IHexGrid;
  readonly combatState?: Pick<IGameState, 'units'> | null;
  readonly rosterUnits?: readonly Pick<IGameUnit, 'id' | 'unitType'>[];
  readonly optionalRules?: readonly string[];
}

/**
 * Resolve the shared combat LOS grid and calculation options for direct
 * attacks, previews, cached projections, indirect spotters, and PLAYTEST_3 C3
 * spotters via the single low-level occupied LOS owner.
 */
export function resolveCombatLineOfSightContext({
  grid,
  combatState,
  rosterUnits,
  optionalRules,
}: ICombatLineOfSightContextInput): ICombatLineOfSightContext {
  return resolveOccupiedLineOfSightContext({
    grid,
    units: combatState?.units,
    rosterUnits,
    optionalRules,
  });
}

export function resolveSessionCombatLineOfSightContext(
  session: Pick<IGameSession, 'currentState' | 'config'> & {
    readonly units?: readonly Pick<IGameUnit, 'id' | 'unitType'>[];
  },
  grid: IHexGrid,
): ICombatLineOfSightContext {
  return resolveCombatLineOfSightContext({
    grid,
    combatState: session.currentState,
    rosterUnits: session.units,
    optionalRules: session.config.optionalRules,
  });
}

export function sessionAttackLineOfSight(
  session: IGameSession,
  grid: IHexGrid,
  attackerId: string,
  targetId: string,
  targetPosition: IHexCoordinate,
): ReturnType<typeof calculateOccupiedLOS> {
  const { units } = session.currentState;
  return calculateOccupiedLOS(
    resolveSessionCombatLineOfSightContext(session, grid),
    units[attackerId].position,
    targetPosition,
    attackerId,
    targetId,
    units,
  );
}

function blockerKindForLOS(
  los: ReturnType<typeof classifyLOS>,
): CombatLineOfSightBlockerKind {
  if (los.engineResult.blockingElevation !== undefined) return 'elevation';
  if (los.state === 'partial') return 'cover';
  if (los.blockerAnnotations[0]?.terrain || los.engineResult.blockingTerrain) {
    return 'terrain';
  }
  return 'unknown';
}

export function lineOfSightBlockerForLOS(
  los: ReturnType<typeof classifyLOS>,
): ICombatLineOfSightBlocker | undefined {
  const annotation = los.blockerAnnotations[0];
  const hex = annotation?.coord ?? los.engineResult.blockedBy;
  if (!hex) return undefined;

  return {
    hex,
    kind: blockerKindForLOS(los),
    terrain: annotation?.terrain ?? los.engineResult.blockingTerrain,
    reason: annotation?.title ?? lineOfSightBlockedDetails(los),
  };
}

export function lineOfSightBlockerReasonForLOS(
  los: ReturnType<typeof classifyLOS>,
): string | undefined {
  if (los.state !== 'blocked') return undefined;
  return (
    lineOfSightBlockerForLOS(los)?.reason ?? lineOfSightBlockedDetails(los)
  );
}
