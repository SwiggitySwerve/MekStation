import type {
  IGameState,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import { removeEquivalentINarcPod } from '@/utils/gameplay/specialWeaponMechanics';

import { applyChainWhipGrapple, releasedGrappleState } from '../attackLinks';
import { releaseSwarm } from '../battlearmor/swarmState';
import { hexNeighbor } from '../hexMath';
import { applyClubResolution } from './improvisedClubs';

function facingToward(
  source: IGameState['units'][string]['position'],
  destination: IGameState['units'][string]['position'],
  fallback: IGameState['units'][string]['facing'],
): IGameState['units'][string]['facing'] {
  for (let facing = 0; facing < 6; facing++) {
    const neighbor = hexNeighbor(source, facing as typeof fallback);
    if (neighbor.q === destination.q && neighbor.r === destination.r) {
      return facing as typeof fallback;
    }
  }
  return fallback;
}

export function applyPhysicalAttackResolved(
  before: IGameState,
  payload: IPhysicalAttackResolvedPayload,
): IGameState {
  const state = applyClubResolution(before, payload);
  // A chain whip's grapple moves nobody and does no damage.
  if (payload.chainWhipGrapple) return applyChainWhipGrapple(state, payload);
  if (!payload.hit && (payload.displacements?.length ?? 0) === 0) {
    return state;
  }

  let units: IGameState['units'] = state.units;

  if (payload.hit) {
    // Sequenced battles and the automatic runner record damage on the location
    // events that go with this summary. Older battles also charged the summary,
    // which their replays retain.
    units = applyPhysicalHitPayload(
      units,
      state.sequencedTurns || state.directResolution
        ? { ...payload, damage: 0 }
        : payload,
    );
  }

  units = applyPhysicalDisplacements(units, payload);

  if (payload.hit && payload.attackType === 'break-grapple') {
    units = applyBreakGrappleResolution(units, payload);
  }

  if (payload.hit && payload.attackType === 'pheromone-gas') {
    units = applyPheromoneImpairment(units, payload.targetId);
  }

  return { ...state, units };
}

/** PheromoneAttackAction's effect: it lasts the battle (TWGameManager.java:13857-13860). */
export function applyPheromoneImpairment(
  units: IGameState['units'],
  targetId: string,
): IGameState['units'] {
  const target = units[targetId];
  if (target?.combatState?.kind !== 'platoon') return units;
  return {
    ...units,
    [targetId]: {
      ...target,
      combatState: {
        kind: 'platoon',
        state: { ...target.combatState.state, pheromoneImpaired: true },
      },
    },
  };
}

function applyPhysicalHitPayload(
  units: IGameState['units'],
  payload: IPhysicalAttackResolvedPayload,
): IGameState['units'] {
  let updatedUnits = applyTargetDamage(units, payload);

  // A squad brushed off is no longer attached (BrushOffAttackHandler).
  if (payload.attackType === 'brush-off') {
    updatedUnits = releaseSwarm(updatedUnits, payload.targetId);
  }

  if (payload.attackType === 'grapple') {
    updatedUnits = applyGrappleResolution(updatedUnits, payload);
  }

  return updatedUnits;
}

function applyTargetDamage(
  units: IGameState['units'],
  payload: IPhysicalAttackResolvedPayload,
): IGameState['units'] {
  const target = units[payload.targetId];
  if (!target) {
    return units;
  }

  const currentDamageThisPhase = target.damageThisPhase ?? 0;
  return {
    ...units,
    [payload.targetId]: {
      ...target,
      ...buildBrushOffTargetState(target, payload),
      damageThisPhase: currentDamageThisPhase + (payload.damage ?? 0),
    },
  };
}

function buildBrushOffTargetState(
  target: IGameState['units'][string],
  payload: IPhysicalAttackResolvedPayload,
): Partial<IGameState['units'][string]> {
  if (payload.attackType !== 'brush-off') {
    return {};
  }

  const brushOffINarcPods =
    target.iNarcPods === undefined
      ? undefined
      : payload.selectedINarcPod
        ? removeEquivalentINarcPod(target.iNarcPods, payload.selectedINarcPod)
        : target.iNarcPods.slice(1);
  return {
    isSwarming: false,
    ...(brushOffINarcPods !== undefined
      ? { iNarcPods: brushOffINarcPods }
      : {}),
  };
}

/** Links the two units and moves the attacker into the target's hex. */
export function applyGrappleResolution(
  units: IGameState['units'],
  payload: Pick<IPhysicalAttackResolvedPayload, 'attackerId' | 'targetId'>,
): IGameState['units'] {
  const attacker = units[payload.attackerId];
  const target = units[payload.targetId];
  if (!attacker || !target) {
    return units;
  }

  return {
    ...units,
    [payload.attackerId]: {
      ...attacker,
      grappledUnitId: payload.targetId,
      isGrappleAttacker: true,
      grappledThisRound: true,
      grappleSide: 'both',
      position: target.position,
    },
    [payload.targetId]: {
      ...target,
      grappledUnitId: payload.attackerId,
      isGrappleAttacker: false,
      grappledThisRound: true,
      grappleSide: 'both',
      facing: ((attacker.facing + 3) % 6) as typeof target.facing,
    },
  };
}

function applyPhysicalDisplacements(
  units: IGameState['units'],
  payload: IPhysicalAttackResolvedPayload,
): IGameState['units'] {
  return (payload.displacements ?? []).reduce<IGameState['units']>(
    (updatedUnits, displacement) => {
      const displacedUnit = updatedUnits[displacement.unitId];
      if (!displacedUnit) {
        return updatedUnits;
      }

      return {
        ...updatedUnits,
        [displacement.unitId]: {
          ...displacedUnit,
          position: displacement.to,
        },
      };
    },
    units,
  );
}

/** Releases both units; one that the break moved turns to face the other. */
export function applyBreakGrappleResolution(
  units: IGameState['units'],
  payload: Pick<
    IPhysicalAttackResolvedPayload,
    'attackerId' | 'targetId' | 'displacements'
  >,
): IGameState['units'] {
  const attacker = units[payload.attackerId];
  const target = units[payload.targetId];
  if (!attacker || !target) {
    return units;
  }

  const movedUnitIds = new Set(
    (payload.displacements ?? [])
      .filter((displacement) => displacement.reason === 'break-grapple')
      .map((displacement) => displacement.unitId),
  );

  return {
    ...units,
    [payload.attackerId]: {
      ...attacker,
      ...releasedGrappleState(),
      facing: movedUnitIds.has(payload.attackerId)
        ? facingToward(attacker.position, target.position, attacker.facing)
        : attacker.facing,
    },
    [payload.targetId]: {
      ...target,
      ...releasedGrappleState(),
      facing: movedUnitIds.has(payload.targetId)
        ? facingToward(target.position, attacker.position, target.facing)
        : target.facing,
    },
  };
}
