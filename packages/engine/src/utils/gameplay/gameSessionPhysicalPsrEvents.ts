import {
  GamePhase,
  type IGameSession,
  type IHexGrid,
  type IPhysicalDisplacement,
  PSRTrigger,
  type IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import { createPSRTriggeredEvent } from './gameEvents';
import { appendEvent } from './gameSessionCore';
import { weaponPhase } from './gameSessionPhysicalSupport';
import { planShovedTerrainPSRs } from './movement/shovedTerrainPsrs';
import {
  CHARGE_HIT_PSR_MODIFIER,
  DFA_TARGET_PSR_MODIFIER,
  type IPhysicalAttackResult,
  type PhysicalAttackType,
} from './physicalAttacks';
import { CHAIN_WHIP_SNARE_PSR } from './physicalAttacks/chainWhip';
import { createPushedAsidePSR } from './pilotingSkillRolls';

interface IPhysicalPsrDescriptor {
  readonly reason: string;
  readonly additionalModifier: number;
  readonly triggerSource: string;
  readonly reasonCode?: PSRTrigger;
  readonly noGround?: true;
}

interface IAppendPhysicalAttackPsrEventsOptions {
  readonly session: IGameSession;
  readonly turn: number;
  readonly payload: IPhysicalAttackDeclaredPayload;
  readonly result: IPhysicalAttackResult;
  readonly targetBasePilotingSkill?: number;
  readonly attackerBasePilotingSkill: number;
  readonly displacements: readonly IPhysicalDisplacement[];
  readonly impossibleDisplacementDestroyedUnitId?: string;
  readonly chargeHitDisplacementBlocked: boolean;
  readonly dfaMissFallApplies: boolean;
  readonly targetSnared?: boolean;
  readonly grid?: IHexGrid;
}

const TARGET_HIT_PSR_BY_ATTACK_TYPE: Partial<
  Record<PhysicalAttackType, IPhysicalPsrDescriptor>
> = {
  kick: {
    reason: 'Kicked',
    additionalModifier: 0,
    triggerSource: PSRTrigger.Kicked,
    reasonCode: PSRTrigger.Kicked,
  },
  charge: {
    reason: 'Charged',
    additionalModifier: CHARGE_HIT_PSR_MODIFIER,
    triggerSource: PSRTrigger.Charged,
    reasonCode: PSRTrigger.Charged,
  },
  dfa: {
    reason: 'Hit by DFA',
    additionalModifier: DFA_TARGET_PSR_MODIFIER,
    triggerSource: PSRTrigger.DFATarget,
    reasonCode: PSRTrigger.DFATarget,
  },
  push: {
    reason: 'Pushed',
    additionalModifier: 0,
    triggerSource: PSRTrigger.Pushed,
    reasonCode: PSRTrigger.Pushed,
  },
  trip: {
    reason: 'Tripped',
    additionalModifier: 0,
    triggerSource: 'trip',
  },
};

const ATTACKER_HIT_PSR_BY_ATTACK_TYPE: Partial<
  Record<
    PhysicalAttackType,
    Pick<IPhysicalPsrDescriptor, 'reason' | 'triggerSource' | 'reasonCode'>
  >
> = {
  charge: {
    reason: 'Hit charge',
    triggerSource: 'charge_attacker_hit',
    reasonCode: PSRTrigger.Charged,
  },
  dfa: {
    reason: 'Executed DFA',
    triggerSource: 'dfa_attacker_hit',
    reasonCode: PSRTrigger.DFATarget,
  },
  thrash: {
    reason: 'Thrashing attack',
    triggerSource: 'thrash_attacker_hit',
  },
};

const ATTACKER_MISS_PSR_BY_ATTACK_TYPE: Partial<
  Record<
    PhysicalAttackType,
    Pick<IPhysicalPsrDescriptor, 'triggerSource' | 'reasonCode'>
  >
> = {
  kick: {
    triggerSource: 'kick_miss',
    reasonCode: PSRTrigger.KickMiss,
  },
  charge: {
    triggerSource: 'charge_miss',
    reasonCode: PSRTrigger.ChargeMiss,
  },
  dfa: {
    triggerSource: 'dfa_miss',
    reasonCode: PSRTrigger.DFAMiss,
  },
};

function targetHitPsrDescriptor(
  attackType: PhysicalAttackType,
): IPhysicalPsrDescriptor {
  return (
    TARGET_HIT_PSR_BY_ATTACK_TYPE[attackType] ?? {
      reason: 'Hit by physical attack',
      additionalModifier: 0,
      triggerSource: 'physical_attack_target',
    }
  );
}

function attackerHitPsrDescriptor(
  attackType: PhysicalAttackType,
  additionalModifier: number,
): IPhysicalPsrDescriptor {
  const descriptor = ATTACKER_HIT_PSR_BY_ATTACK_TYPE[attackType];
  return {
    reason: descriptor?.reason ?? `Hit ${attackType}`,
    additionalModifier,
    triggerSource: descriptor?.triggerSource ?? 'physical_attacker_hit',
    ...(descriptor?.reasonCode !== undefined
      ? { reasonCode: descriptor.reasonCode }
      : {}),
  };
}

function attackerMissPsrDescriptor(
  attackType: PhysicalAttackType,
  additionalModifier: number,
): IPhysicalPsrDescriptor {
  const descriptor = ATTACKER_MISS_PSR_BY_ATTACK_TYPE[attackType];
  return {
    reason: `Missed ${attackType}`,
    additionalModifier,
    triggerSource: descriptor?.triggerSource ?? 'physical_miss',
    ...(descriptor?.reasonCode !== undefined
      ? { reasonCode: descriptor.reasonCode }
      : {}),
  };
}

function appendPhysicalPsrEvent(
  session: IGameSession,
  options: {
    readonly turn: number;
    readonly unitId: string;
    readonly descriptor: IPhysicalPsrDescriptor;
    readonly basePilotingSkill?: number;
    readonly phase?: GamePhase;
  },
): IGameSession {
  return appendEvent(
    session,
    createPSRTriggeredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: options.turn,
      phase: options.phase ?? weaponPhase(session) ?? GamePhase.PhysicalAttack,
      unitId: options.unitId,
      reason: options.descriptor.reason,
      additionalModifier: options.descriptor.additionalModifier,
      triggerSource: options.descriptor.triggerSource,
      basePilotingSkill: options.basePilotingSkill,
      reasonCode: options.descriptor.reasonCode,
      ...(options.descriptor.noGround ? { noGround: true } : {}),
    }),
  );
}

interface IShovedChecks {
  readonly turn: number;
  readonly displacements: readonly IPhysicalDisplacement[];
  /** The unit that did the displacing; its own checks are not owed here. */
  readonly moverId: string;
  readonly grid?: IHexGrid;
  /** Omitted: the physical attack phase. */
  readonly phase?: GamePhase;
}

/** The domino and fallen-on rolls of every unit pushed aside. */
function appendPushedAsidePsrEvents(
  session: IGameSession,
  { turn, displacements, phase }: IShovedChecks,
): IGameSession {
  return displacements.reduce((current, displacement) => {
    const descriptor = createPushedAsidePSR(displacement);
    if (!descriptor) return current;
    const { unitId } = displacement;
    const unit =
      current.currentState.units[unitId] ??
      current.units.find(({ id }) => id === unitId);
    return appendPhysicalPsrEvent(current, {
      turn,
      unitId,
      descriptor,
      basePilotingSkill: unit?.piloting,
      phase,
    });
  }, session);
}

/** The water, swamp and building rolls of every displaced unit. */
function appendShovedTerrainPsrEvents(
  session: IGameSession,
  { grid, turn, displacements, moverId, phase }: IShovedChecks,
): IGameSession {
  if (!grid) return session;
  return displacements.reduce((current, displacement) => {
    const { unitId } = displacement;
    const state = current.currentState.units[unitId];
    if (!state || state.destroyed) return current;
    const roster = current.units.find(({ id }) => id === unitId);
    return planShovedTerrainPSRs({
      grid,
      unit: {
        ...state,
        unitType: state.unitType ?? roster?.unitType,
        tonnage: state.tonnage ?? roster?.tonnage,
      },
      displacement,
      attackerId: moverId,
      optionalRules: current.config.optionalRules,
    }).reduce(
      (next, psr) =>
        appendPhysicalPsrEvent(next, {
          turn,
          unitId,
          descriptor: psr,
          basePilotingSkill: roster?.piloting,
          phase,
        }),
      current,
    );
  }, session);
}

/** Every roll units owe for being displaced. */
export function appendDisplacedUnitChecks(
  session: IGameSession,
  options: IShovedChecks,
): IGameSession {
  return appendShovedTerrainPsrEvents(
    appendPushedAsidePsrEvents(session, options),
    options,
  );
}

export function appendPhysicalAttackPsrEvents(
  options: IAppendPhysicalAttackPsrEventsOptions,
): IGameSession {
  const { payload, result } = options;
  let currentSession = options.session;

  if (
    result.hit &&
    result.targetPSR &&
    options.impossibleDisplacementDestroyedUnitId !== payload.targetId &&
    !options.chargeHitDisplacementBlocked
  ) {
    currentSession = appendPhysicalPsrEvent(currentSession, {
      turn: options.turn,
      unitId: payload.targetId,
      descriptor: targetHitPsrDescriptor(payload.attackType),
      basePilotingSkill: options.targetBasePilotingSkill,
    });
  }

  if (options.targetSnared) {
    currentSession = appendPhysicalPsrEvent(currentSession, {
      turn: options.turn,
      unitId: payload.targetId,
      descriptor: CHAIN_WHIP_SNARE_PSR,
      basePilotingSkill: options.targetBasePilotingSkill,
    });
  }

  if (
    result.hit &&
    result.attackerPSR &&
    !options.chargeHitDisplacementBlocked
  ) {
    currentSession = appendPhysicalPsrEvent(currentSession, {
      turn: options.turn,
      unitId: payload.attackerId,
      descriptor: attackerHitPsrDescriptor(
        payload.attackType,
        result.attackerPSRModifier,
      ),
      basePilotingSkill: options.attackerBasePilotingSkill,
    });
  }

  if (
    !result.hit &&
    result.attackerPSR &&
    options.impossibleDisplacementDestroyedUnitId !== payload.attackerId &&
    !options.dfaMissFallApplies
  ) {
    currentSession = appendPhysicalPsrEvent(currentSession, {
      turn: options.turn,
      unitId: payload.attackerId,
      descriptor: attackerMissPsrDescriptor(
        payload.attackType,
        result.attackerPSRModifier,
      ),
      basePilotingSkill: options.attackerBasePilotingSkill,
    });
    if (result.attackerGripPSR)
      currentSession = appendPhysicalPsrEvent(currentSession, {
        turn: options.turn,
        unitId: payload.attackerId,
        descriptor: attackerMissPsrDescriptor(payload.attackType, 0),
        basePilotingSkill: options.attackerBasePilotingSkill,
      });
  }

  return appendDisplacedUnitChecks(currentSession, {
    turn: options.turn,
    displacements: options.displacements,
    moverId: payload.attackerId,
    grid: options.grid,
  });
}
