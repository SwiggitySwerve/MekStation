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

import { entryAt } from '@/utils/indexed';

import { sightOfShot } from './buildingShelter';
import { lineOfSightBlockedDetails } from './combatProjection.targeting';
import {
  calculateOccupiedLOS,
  resolveOccupiedLineOfSightContext,
  type IOccupiedLineOfSightContext,
} from './lineOfSight.occupied';

export type ICombatLineOfSightContext = IOccupiedLineOfSightContext;

interface ICombatLineOfSightContextInput {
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

/** The line a direct shot of the attacker has. */
export function sessionAttackLineOfSight(
  session: IGameSession,
  grid: IHexGrid,
  attackerId: string,
  targetId: string,
  targetPosition: IHexCoordinate,
): ReturnType<typeof calculateOccupiedLOS> {
  const { phase, turn, units } = session.currentState;
  const attacker = entryAt(units, attackerId);
  const target = units[targetId];
  return sightOfShot(
    calculateOccupiedLOS(
      resolveSessionCombatLineOfSightContext(session, grid),
      attacker.position,
      targetPosition,
      attackerId,
      targetId,
      units,
    ),
    { events: session.events, turn, phase, board: grid },
    attacker,
    target && { ...target, position: targetPosition },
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
