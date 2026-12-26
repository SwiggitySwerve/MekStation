import type {
  IFallDrop,
  IPSRTriggerTarget,
} from '@/types/gameplay/GameSessionStateTypes';

import {
  GameEventType,
  type IGameEvent,
  type IPSRResolvedPayload,
  type IPSRResolutionTarget,
  type IPSRTriggeredPayload,
  type PSRTrigger,
} from '@/types/gameplay';
import {
  buildPsrResolvedPayload,
  projectPsrTriggerTarget,
} from '@/utils/gameplay/pilotingSkillRolls/eventTargets';

import * as statusCheckCommon from './statusChecksCommon';

type ICreatePSRTriggeredEventInput =
  statusCheckCommon.IStatusCheckEventContext &
    IPSRTriggerTarget & {
      readonly reason: string;
      readonly additionalModifier: number;
      readonly triggerSource: string;
      readonly basePilotingSkill?: number;
      readonly reasonCode?: PSRTrigger;
      readonly fallDrop?: IFallDrop;
      readonly terrainLevel?: number;
      readonly actuatorLeg?: IPSRTriggeredPayload['actuatorLeg'];
    };

type ICreatePSRResolvedEventInput = statusCheckCommon.IStatusCheckEventContext &
  IPSRResolutionTarget & {
    readonly roll: number;
    readonly modifiers: number;
    readonly passed: boolean;
    readonly reason: string;
    readonly reasonCode?: PSRTrigger;
  } & Pick<
    IPSRResolvedPayload,
    | 'edgeReroll'
    | 'edgeSuperseded'
    | 'edgeTrigger'
    | 'edgePointsRemaining'
    | 'rolls'
    | 'outOfControl'
    | 'altitudeLost'
  >;

export function createPSRTriggeredEvent(
  input: ICreatePSRTriggeredEventInput,
): IGameEvent {
  const payload: IPSRTriggeredPayload = {
    unitId: input.unitId,
    reason: input.reason,
    additionalModifier: input.additionalModifier,
    triggerSource: input.triggerSource,
    ...(input.basePilotingSkill !== undefined
      ? { basePilotingSkill: input.basePilotingSkill }
      : {}),
    ...(input.reasonCode !== undefined ? { reasonCode: input.reasonCode } : {}),
    ...(input.fallDrop !== undefined ? { fallDrop: input.fallDrop } : {}),
    ...(input.terrainLevel !== undefined
      ? { terrainLevel: input.terrainLevel }
      : {}),
    ...(input.actuatorLeg !== undefined
      ? { actuatorLeg: input.actuatorLeg }
      : {}),
    ...projectPsrTriggerTarget(input),
  };

  return statusCheckCommon.createStatusCheckEvent(
    GameEventType.PSRTriggered,
    input,
    payload,
  );
}

export function createPSRResolvedEvent(
  input: ICreatePSRResolvedEventInput,
): IGameEvent {
  const details = {
    roll: input.roll,
    modifiers: input.modifiers,
    passed: input.passed,
    reason: input.reason,
    ...(input.reasonCode !== undefined ? { reasonCode: input.reasonCode } : {}),
    ...(input.edgeReroll ? { edgeReroll: true } : {}),
    ...(input.edgeSuperseded ? { edgeSuperseded: true } : {}),
    ...(input.edgeTrigger !== undefined
      ? {
          edgeTrigger: input.edgeTrigger,
          edgePointsRemaining: input.edgePointsRemaining,
        }
      : {}),
    ...(input.rolls ? { rolls: input.rolls } : {}),
    ...(input.outOfControl !== undefined
      ? { outOfControl: input.outOfControl }
      : {}),
    ...(input.altitudeLost ? { altitudeLost: input.altitudeLost } : {}),
  };
  const payload: IPSRResolvedPayload = buildPsrResolvedPayload(
    input,
    { unitId: input.unitId },
    details,
  );

  return statusCheckCommon.createStatusCheckEvent(
    GameEventType.PSRResolved,
    input,
    payload,
  );
}
