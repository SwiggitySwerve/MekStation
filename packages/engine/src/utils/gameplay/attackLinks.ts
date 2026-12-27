import type {
  IGameState,
  IPhysicalAttackResolvedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { swarmHostId } from './battlearmor/swarm';
import { chainWhipPartnerId } from './chainWhipHold';
import { getUnitOperability } from './unitOperability';

/** The existing break-grapple result, shared by reducer and runner. */
export function releasedGrappleState(): Pick<
  IUnitGameState,
  | 'grappledUnitId'
  | 'isGrappleAttacker'
  | 'grappledThisRound'
  | 'grappleSide'
  | 'isChainWhipGrappled'
> {
  return {
    grappledUnitId: undefined,
    isGrappleAttacker: undefined,
    grappledThisRound: false,
    grappleSide: undefined,
    isChainWhipGrappled: false,
  };
}

/**
 * A chain whip's grapple, or the roll that keeps it. A grip that takes leaves
 * both units where they stand (TWGameManager.java:15108-15127); a failed keep
 * lets go (17824-17829).
 */
export function applyChainWhipGrapple(
  state: IGameState,
  payload: IPhysicalAttackResolvedPayload,
): IGameState {
  const grip = payload.chainWhipGrapple;
  const attacker = state.units[payload.attackerId];
  const target = state.units[payload.targetId];
  if (!grip || !attacker || !target) return state;
  if (grip.check === 'hold')
    return payload.hit ? state : releaseGrip(state, attacker, target);
  if (!payload.hit) return state;
  const gripped = (
    unit: IUnitGameState,
    partnerId: string,
    arm: 'left' | 'right' | undefined,
    holder: boolean,
  ): IUnitGameState => ({
    ...unit,
    grappledUnitId: partnerId,
    isGrappleAttacker: holder,
    grappledThisRound: true,
    grappleSide: arm,
    isChainWhipGrappled: true,
  });
  return {
    ...state,
    units: {
      ...state.units,
      [attacker.id]: gripped(attacker, target.id, grip.attackerArm, true),
      [target.id]: gripped(target, attacker.id, grip.targetArm, false),
    },
  };
}

function releaseGrip(
  state: IGameState,
  first: IUnitGameState,
  second: IUnitGameState,
): IGameState {
  return {
    ...state,
    units: {
      ...state.units,
      [first.id]: { ...first, ...releasedGrappleState() },
      [second.id]: { ...second, ...releasedGrappleState() },
    },
  };
}

/**
 * The holder of a chain whip grip lets go by spending movement points
 * (TWGameManager.java:4600-4618).
 */
export function releaseChainWhipOnMove(
  state: IGameState,
  unitId: string,
  mpUsed: number,
): IGameState {
  const holder = state.units[unitId];
  if (!holder || holder.isGrappleAttacker !== true || !(mpUsed > 0))
    return state;
  const held = state.units[chainWhipPartnerId(holder) ?? ''];
  return held ? releaseGrip(state, holder, held) : state;
}

/** Preserve the historical event-fold shape: remove the optional target key. */
function withoutSwarmTarget<T extends { readonly swarmingUnitId?: string }>(
  state: T,
): Omit<T, 'swarmingUnitId'> {
  const { swarmingUnitId: _swarmingUnitId, ...rest } = state;
  return rest;
}

/** A squad or platoon off the unit it swarms. */
export function detachedSwarmer(unit: IUnitGameState): IUnitGameState {
  const { combatState } = unit;
  return {
    ...unit,
    isSwarming: false,
    ...(combatState?.kind === 'squad'
      ? {
          combatState: {
            ...combatState,
            state: withoutSwarmTarget(combatState.state),
          },
        }
      : {}),
    ...(combatState?.kind === 'platoon'
      ? {
          combatState: {
            ...combatState,
            state: withoutSwarmTarget(combatState.state),
          },
        }
      : {}),
  };
}

/**
 * Release only relationships involving an off-field participant. Call at the
 * existing exit commit, including direct destruction before UnitDestroyed.
 * See ATTACK_LINK_RULES.md for pinned rules and the grappled-retreat deviation.
 */
export function clearAttackLinks(
  state: IGameState,
  unitId: string,
): IGameState {
  const exited = state.units[unitId];
  if (!exited || getUnitOperability(exited).onField) return state;

  let units = state.units;
  for (const [id, unit] of Object.entries(state.units)) {
    const released = releaseUnitLinks(unit, id === unitId, exited);
    if (released !== unit) {
      if (units === state.units) units = { ...units };
      units[id] = released;
    }
  }
  return units === state.units ? state : { ...state, units };
}

function releaseUnitLinks(
  unit: IUnitGameState,
  isExiting: boolean,
  exited: IUnitGameState,
): IUnitGameState {
  let next = unit;
  const sharesGrapple =
    isExiting ||
    unit.grappledUnitId === exited.id ||
    (exited.grappledUnitId === unit.id && unit.grappledUnitId === undefined);
  const hasGrapple =
    unit.grappledUnitId !== undefined ||
    unit.isGrappleAttacker !== undefined ||
    unit.grappledThisRound === true ||
    unit.grappleSide !== undefined ||
    unit.isChainWhipGrappled === true;
  if (sharesGrapple && hasGrapple)
    next = { ...next, ...releasedGrappleState() };

  const hostId = swarmHostId(unit);
  if (hostId !== undefined && (isExiting || hostId === exited.id)) {
    next = detachedSwarmer(next);
  } else if (isExiting && unit.isSwarming === true) {
    next = { ...next, isSwarming: false };
  }

  if (
    unit.swarmedByUnitId !== undefined &&
    (isExiting || unit.swarmedByUnitId === exited.id)
  ) {
    next = { ...next, swarmedByUnitId: undefined };
  }

  const releaseOutgoing =
    isExiting ||
    unit.displacementAttackTargetId === exited.id ||
    (exited.targetedByDisplacementAttackerId === unit.id &&
      unit.displacementAttackTargetId === undefined);
  const hasOutgoing =
    unit.displacementAttackTargetId !== undefined ||
    unit.isMakingDFA === true ||
    unit.isMakingDisplacementAttack === true ||
    unit.isPushing === true;
  if (releaseOutgoing && hasOutgoing) {
    next = {
      ...next,
      displacementAttackTargetId: undefined,
      isMakingDFA: false,
      isMakingDisplacementAttack: false,
      isPushing: false,
    };
  }
  if (
    unit.targetedByDisplacementAttackerId !== undefined &&
    (isExiting || unit.targetedByDisplacementAttackerId === exited.id)
  ) {
    next = { ...next, targetedByDisplacementAttackerId: undefined };
  }
  return next;
}
