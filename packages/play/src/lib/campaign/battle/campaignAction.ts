/**
 * The closed action vocabulary shared by solo player, AI and simulation.
 */
import { z } from 'zod';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import {
  GamePhase,
  GameStatus,
  isMovementStateOrder,
  type GameSide,
  type IGameSession,
} from '@/types/gameplay';
import { MovementType } from '@/types/gameplay/HexGridInterfaces';
import {
  ActivateMovementEnhancementIntentSchema,
  AdvancePhaseIntentSchema,
  ChangeAltitudeIntentSchema,
  AttackIntentSchema,
  HexAttackIntentSchema,
  BombIntentSchema,
  StrafeIntentSchema,
  ClearTurretJamIntentSchema,
  ClearWeaponJamIntentSchema,
  ConcedeIntentSchema,
  DeclareResultIntentSchema,
  MoveIntentSchema,
  PassIntentSchema,
  PhysicalIntentSchema,
  RequestSpotIntentSchema,
  SwitchStealthArmorIntentSchema,
  SwitchEquipmentIntentSchema,
  UnitOrderIntentSchema,
  EjectIntentSchema,
  FlyIntentSchema,
  WithdrawIntentSchema,
  ArrivalHexIntentSchema,
  EnterTunnelIntentSchema,
  C3NetworkIntentSchema,
} from '@/types/multiplayer/Protocol';
import { chooseArrivalHex } from '@/utils/gameplay/arrivalHex';
import { chooseC3Network } from '@/utils/gameplay/c3Network/order';
import { mayOrderEquipmentSwitch } from '@/utils/gameplay/equipmentSwitch';
import {
  getActivePhaseUnitId,
  GameplayActionRefused as CampaignActionRefused,
} from '@/utils/gameplay/gameSessionActivation';
import { mayOrderMovementEnhancement } from '@/utils/gameplay/movement/movementBoosterState';
import {
  customResultRefusal,
  type VictoryWinner,
} from '@/utils/gameplay/objectives/customVictory';
import { phaseOfMeleeOrder } from '@/utils/gameplay/physicalTiming';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { spotRefusal } from '@/utils/gameplay/spotRefusal';
import {
  mayOrderStealthArmorSwitch,
  orderedStealthArmorOn,
} from '@/utils/gameplay/stealthArmorSwitch';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { mayGiveUnitOrder } from '@/utils/gameplay/unitOrders';
import { mayOrderTurretJamCleared } from '@/utils/gameplay/vehicleTurretLifecycle';
import { mayOrderWeaponJamCleared } from '@/utils/gameplay/vehicleWeaponJam';
import { entryAt } from '@/utils/indexed';

export const campaignActionSchema = z.discriminatedUnion('kind', [
  MoveIntentSchema.extend({
    to: MoveIntentSchema.shape.to.strict(),
    movementType: z.enum(MovementType),
  }).strict(),
  AttackIntentSchema.strict(),
  HexAttackIntentSchema.strict(),
  StrafeIntentSchema.strict(),
  BombIntentSchema.strict(),
  PhysicalIntentSchema.strict(),
  RequestSpotIntentSchema.strict(),
  AdvancePhaseIntentSchema.strict(),
  ConcedeIntentSchema.strict(),
  DeclareResultIntentSchema.strict(),
  PassIntentSchema.strict(),
  ClearTurretJamIntentSchema.strict(),
  ClearWeaponJamIntentSchema.strict(),
  SwitchStealthArmorIntentSchema.strict(),
  SwitchEquipmentIntentSchema.strict(),
  UnitOrderIntentSchema.strict(),
  FlyIntentSchema.strict(),
  WithdrawIntentSchema.strict(),
  EjectIntentSchema.strict(),
  C3NetworkIntentSchema.strict(),
  ArrivalHexIntentSchema.strict(),
  // No campaign map has tunnels; the engine refuses it there, with the reason.
  EnterTunnelIntentSchema.strict(),
  ActivateMovementEnhancementIntentSchema.strict(),
  // The engine refuses an order the unit may not give.
  ChangeAltitudeIntentSchema.strict(),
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
  if (action.kind === 'DeclareResult') {
    const refusal = customResultRefusal(
      session.currentState,
      action.side as GameSide | undefined,
      action.winner as VictoryWinner | null,
    );
    if (refusal) throw new CampaignActionRefused(refusal);
    return action;
  }
  // Not part of an activation: any of the side's units may be chosen.
  if (action.kind === 'ChooseC3Network') {
    if (chooseC3Network(session, action.unitId, action.peerId) === session)
      throw new CampaignActionRefused('That C3 link cannot be chosen now');
    return action;
  }
  if (action.kind === 'ChooseArrivalHex') {
    const board = createRecoveredGridFromSession(session);
    if (chooseArrivalHex(session, board, action.unitId, action.hex) === session)
      throw new CampaignActionRefused('That unit cannot arrive there');
    return action;
  }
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
    ((action.kind === 'Attack' ||
      action.kind === 'HexAttack' ||
      action.kind === 'Strafe' ||
      action.kind === 'Bomb') &&
      phase !== GamePhase.WeaponAttack) ||
    ((action.kind === 'Move' ||
      action.kind === 'Fly' ||
      action.kind === 'ChangeAltitude') &&
      phase !== GamePhase.Movement) ||
    (action.kind === 'Physical' &&
      phase !== phaseOfMeleeOrder(action.attackType))
  )
    throw new CampaignActionRefused('Action is not available in this phase');
  if (action.kind === 'RequestSpot') {
    const refusal = spotRefusal(session, unitId, action.targetId);
    if (refusal) throw new CampaignActionRefused(refusal);
  }
  if (
    action.kind === 'ClearTurretJam' &&
    !mayOrderTurretJamCleared(session, unitId)
  )
    throw new CampaignActionRefused('No turret jam can be cleared now');
  if (
    action.kind === 'ClearWeaponJam' &&
    !mayOrderWeaponJamCleared(session, unitId, action.weaponId)
  )
    throw new CampaignActionRefused('That weapon jam cannot be cleared now');
  if (
    action.kind === 'SwitchStealthArmor' &&
    (!mayOrderStealthArmorSwitch(session, unitId) ||
      orderedStealthArmorOn(entryAt(units, unitId)) === action.on)
  )
    throw new CampaignActionRefused('Stealth armor cannot be switched now');
  if (
    action.kind === 'SwitchEquipment' &&
    !mayOrderEquipmentSwitch(session, unitId, action.on, action.weaponId)
  )
    throw new CampaignActionRefused('That equipment cannot be switched now');
  if (
    action.kind === 'UnitOrder' &&
    // The session itself refuses a change of mode or altitude, with the reason.
    !isMovementStateOrder(action.order) &&
    !mayGiveUnitOrder(session, unitId, action.order, action)
  )
    throw new CampaignActionRefused('That order cannot be given now');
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
      entryAt(units, action.targetId).side === entryAt(units, unitId).side)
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
