import {
  GameEventType,
  type IGameEvent,
  type IPSRResolvedPayload,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import {
  buildPsrResolvedPayload,
  projectPsrTriggerTarget,
} from '@/utils/gameplay/pilotingSkillRolls/eventTargets';

import * as statusCheckCommon from './statusChecksCommon';

type ICreatePSRTriggeredEventInput =
  statusCheckCommon.IStatusCheckEventContext & IPSRTriggeredPayload;

type ICreatePSRResolvedEventInput = statusCheckCommon.IStatusCheckEventContext &
  IPSRResolvedPayload;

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
