import type { IGameState } from '@/types/gameplay';

import { releasedGrappleState } from '@/utils/gameplay/attackLinks';
import { translateHex } from '@/utils/gameplay/physicalAttacks';

export function applyGrappleState(
  state: IGameState,
  attackerId: string,
  targetId: string,
): IGameState {
  const attacker = state.units[attackerId];
  const target = state.units[targetId];
  if (!attacker || !target) return state;

  return {
    ...state,
    units: {
      ...state.units,
      [attackerId]: {
        ...attacker,
        grappledUnitId: targetId,
        isGrappleAttacker: true,
        grappledThisRound: true,
        grappleSide: 'both',
        position: target.position,
      },
      [targetId]: {
        ...target,
        grappledUnitId: attackerId,
        isGrappleAttacker: false,
        grappledThisRound: true,
        grappleSide: 'both',
        facing: ((attacker.facing + 3) % 6) as typeof target.facing,
      },
    },
  };
}

export function facingToward(
  source: IGameState['units'][string]['position'],
  destination: IGameState['units'][string]['position'],
  fallback: IGameState['units'][string]['facing'],
): IGameState['units'][string]['facing'] {
  for (let facing = 0; facing < 6; facing++) {
    const translated = translateHex(source, facing as typeof fallback);
    if (translated.q === destination.q && translated.r === destination.r) {
      return facing as typeof fallback;
    }
  }
  return fallback;
}

export function applyBreakGrappleState(options: {
  readonly state: IGameState;
  readonly attackerId: string;
  readonly targetId: string;
  readonly displacements: readonly {
    readonly unitId: string;
    readonly reason: string;
  }[];
}): IGameState {
  const { attackerId, displacements, state, targetId } = options;
  const attacker = state.units[attackerId];
  const target = state.units[targetId];
  if (!attacker || !target) return state;

  const attackerMoved = displacements.some(
    (displacement) =>
      displacement.reason === 'break-grapple' &&
      displacement.unitId === attackerId,
  );
  const targetMoved = displacements.some(
    (displacement) =>
      displacement.reason === 'break-grapple' &&
      displacement.unitId === targetId,
  );

  return {
    ...state,
    units: {
      ...state.units,
      [attackerId]: {
        ...attacker,
        ...releasedGrappleState(),
        facing: attackerMoved
          ? facingToward(attacker.position, target.position, attacker.facing)
          : attacker.facing,
      },
      [targetId]: {
        ...target,
        ...releasedGrappleState(),
        facing: targetMoved
          ? facingToward(target.position, attacker.position, target.facing)
          : target.facing,
      },
    },
  };
}
