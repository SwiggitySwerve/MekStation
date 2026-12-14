/**
 * The closed action vocabulary shared by solo player, AI and simulation.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import { z } from 'zod';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { GamePhase, GameStatus, type IGameSession } from '@/types/gameplay';
import { MovementType } from '@/types/gameplay/HexGridInterfaces';
import {
  AdvancePhaseIntentSchema,
  AttackIntentSchema,
  ConcedeIntentSchema,
  MoveIntentSchema,
  PhysicalIntentSchema,
} from '@/types/multiplayer/Protocol';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { lockAttack, lockMovement } from '@/utils/gameplay/gameSessionCore';

export const campaignActionSchema = z.discriminatedUnion('kind', [
  MoveIntentSchema.extend({
    to: MoveIntentSchema.shape.to.strict(),
    movementType: z.enum(MovementType),
  }).strict(),
  AttackIntentSchema.strict(),
  PhysicalIntentSchema.strict(),
  AdvancePhaseIntentSchema.strict(),
  ConcedeIntentSchema.strict(),
  z.strictObject({ kind: z.literal('Pass'), unitId: z.string().min(1) }),
]);

export type CampaignAction = z.infer<typeof campaignActionSchema>;

/** Proposal errors allow an automated Pass. Integrity and engine errors propagate. */
export class CampaignActionRefused extends Error {}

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

/** Pass is local to this command path. Use the engine's locks, including
 * the final declaration reveal. There is no new multiplayer wire intent. */
export function campaignIntent(
  action: CampaignAction,
):
  | Exclude<CampaignAction, { kind: 'Pass' }>
  | ((scratch: InteractiveSession) => void) {
  if (action.kind !== 'Pass') return action;
  return (scratch: InteractiveSession) => {
    const session = scratch.getSession();
    if (session.currentState.phase === GamePhase.PhysicalAttack) {
      scratch.completePhysicalAttack(action.unitId);
      return;
    }
    const lock =
      session.currentState.phase === GamePhase.Movement
        ? lockMovement
        : lockAttack;
    const locked = lock(session, action.unitId);
    for (const event of locked.events.slice(session.events.length))
      scratch.appendEvent(event);
  };
}
