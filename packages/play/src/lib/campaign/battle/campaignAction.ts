/**
 * The closed action vocabulary shared by solo player, AI and simulation.
 */
import { z } from 'zod';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { GamePhase, GameStatus, type IGameSession } from '@/types/gameplay';
import { MovementType } from '@/types/gameplay/HexGridInterfaces';
import {
  ActivateMovementEnhancementIntentSchema,
  AdvancePhaseIntentSchema,
  AttackIntentSchema,
  ClearTurretJamIntentSchema,
  ConcedeIntentSchema,
  MoveIntentSchema,
  PassIntentSchema,
  PhysicalIntentSchema,
  SwitchStealthArmorIntentSchema,
} from '@/types/multiplayer/Protocol';
import {
  getActivePhaseUnitId,
  GameplayActionRefused as CampaignActionRefused,
} from '@/utils/gameplay/gameSessionActivation';
import { mayOrderMovementEnhancement } from '@/utils/gameplay/gameSessionMovementEnhancements';
import {
  mayOrderStealthArmorSwitch,
  orderedStealthArmorOn,
} from '@/utils/gameplay/stealthArmorSwitch';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { mayOrderTurretJamCleared } from '@/utils/gameplay/vehicleTurretLifecycle';

export const campaignActionSchema = z.discriminatedUnion('kind', [
  MoveIntentSchema.extend({
    to: MoveIntentSchema.shape.to.strict(),
    movementType: z.enum(MovementType),
  }).strict(),
  AttackIntentSchema.strict(),
  PhysicalIntentSchema.strict(),
  AdvancePhaseIntentSchema.strict(),
  ConcedeIntentSchema.strict(),
  PassIntentSchema.strict(),
  ClearTurretJamIntentSchema.strict(),
  SwitchStealthArmorIntentSchema.strict(),
  ActivateMovementEnhancementIntentSchema.strict(),
]);

export type CampaignAction = z.infer<typeof campaignActionSchema>;

/** Proposal errors allow an automated Pass. Integrity and engine errors propagate. */
export { CampaignActionRefused };

export function campaignActivation(session: IGameSession): string | null {
  const { phase, status } = session.currentState;
  if (status !== GameStatus.Active) throw new Error('Battle is not active');
  if (
    phase !== GamePhase.Movement &&
    phase !== GamePhase.WeaponAttack &&
    phase !== GamePhase.PhysicalAttack
  )
    return null;
  return getActivePhaseUnitId(session);
}

export function parseCampaignAction(
  session: IGameSession,
  input: unknown,
): CampaignAction {
  const parsed = campaignActionSchema.safeParse(input);
  if (!parsed.success)
    throw new CampaignActionRefused(parsed.error.message, {
      cause: parsed.error,
    });
  const action = parsed.data;
  const active = campaignActivation(session);
  if (action.kind === 'Concede') return action;
  if (action.kind === 'AdvancePhase') {
    if (
      Boolean(pendingInitiativeWinner(session)) !==
      (action.firstMover !== undefined)
    )
      throw new CampaignActionRefused(
        'Expected an initiative choice only after a roll',
      );
    if (active)
      throw new CampaignActionRefused('An activation is still pending');
    return action;
  }
  const unitId = 'attackerId' in action ? action.attackerId : action.unitId;
  if (active !== unitId)
    throw new CampaignActionRefused('Expected the active campaign unit');
  const { phase, units } = session.currentState;
  if (
    (action.kind === 'Attack' && phase !== GamePhase.WeaponAttack) ||
    (action.kind === 'Move' && phase !== GamePhase.Movement) ||
    (action.kind === 'Physical' && phase !== GamePhase.PhysicalAttack)
  )
    throw new CampaignActionRefused('Action is not available in this phase');
  if (
    action.kind === 'ClearTurretJam' &&
    !mayOrderTurretJamCleared(session, unitId)
  )
    throw new CampaignActionRefused('No turret jam can be cleared now');
  if (
    action.kind === 'SwitchStealthArmor' &&
    (!mayOrderStealthArmorSwitch(session, unitId) ||
      orderedStealthArmorOn(units[unitId]) === action.on)
  )
    throw new CampaignActionRefused('Stealth armor cannot be switched now');
  if (
    action.kind === 'ActivateMovementEnhancement' &&
    !mayOrderMovementEnhancement(session, unitId, action.enhancement)
  )
    throw new CampaignActionRefused(
      `${action.enhancement} cannot be activated now`,
    );
  if (
    'targetId' in action &&
    (!Object.hasOwn(units, action.targetId) ||
      units[action.targetId].side === units[unitId].side)
  )
    throw new CampaignActionRefused('Expected an opposing target');
  if (
    action.kind === 'Attack' &&
    new Set(action.weaponIds).size !== action.weaponIds.length
  )
    throw new CampaignActionRefused('Repeated weapon in attack');
  return action;
}

/** Keep the original campaign callback for passes in older battles. */
export function campaignIntent(
  action: CampaignAction,
):
  | Exclude<CampaignAction, { kind: 'Pass' }>
  | ((scratch: InteractiveSession) => void) {
  if (action.kind !== 'Pass') return action;
  return (scratch: InteractiveSession) => scratch.passActivation(action.unitId);
}
