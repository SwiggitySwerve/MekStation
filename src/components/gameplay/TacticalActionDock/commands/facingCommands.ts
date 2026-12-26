/**
 * Facing command family — rotate left, rotate right, torso twist.
 *
 * The map and dock share this list. A confirmed legacy turn ends the
 * activation. With the composer open, the map's facing picker drafts
 * the turn and the player confirms it through Lock In.
 */

import {
  GamePhase,
  type ITacticalCommand,
  type IChargeOrder,
  type ICommandAmount,
  type ITacticalCommandContext,
  type OfferedUnitOrder,
  type IEquipmentOrder,
  type IWeaponJamOrder,
} from '@/types/gameplay';
import { ammoDumpOrderId } from '@/types/gameplay/GameSessionStatusEvents';

import {
  CHARGE_QUESTION,
  CLEAR_TURRET_JAM_ORDER,
  clearWeaponJamOrder,
  stealthArmorOrder,
  unitOrderText,
} from '../../unitSystemOrders';
import {
  activeUnitTurnAvailability,
  commitStaticAction,
} from './commandDescriptorHelpers';

/**
 * Rotate Left / Right commit an immediate same-hex move and lock it. While
 * the Movement Intent Composer owns the order, facing belongs to its draft
 * (waypoint and final-facing pickers) and only Lock In commits, so the
 * in-place turns are withheld from the dock and both context menus.
 * Likewise the Attack Intent Composer drafts the torso twist and declares
 * it at Fire, so the immediate twist is withheld while it is active.
 */
export function buildFacingCommands(
  ctx?: ITacticalCommandContext,
): readonly ITacticalCommand[] {
  const movementComposerOwnsOrder = ctx?.movementComposerActive === true;
  const attackComposerOwnsOrder = ctx?.attackComposerActive === true;
  return [
    ...(movementComposerOwnsOrder
      ? []
      : [FacingRotateLeftCommand, FacingRotateRightCommand]),
    ...(attackComposerOwnsOrder ? [] : [FacingTorsoTwistCommand]),
    ...buildUnitSystemCommands(ctx),
  ];
}

/** The jam, Stealth Armor, ECM, shutdown and dodge orders, for the unit that may be told to. */
export function buildUnitSystemCommands(
  ctx?: Pick<
    ITacticalCommandContext,
    | 'activeUnitCanClearTurretJam'
    | 'activeUnitWeaponJams'
    | 'activeUnitStealthArmorOrder'
    | 'activeUnitEquipmentOrders'
    | 'activeUnitOrders'
    | 'activeUnitCharges'
    | 'activeUnitDetonation'
    | 'activeUnitAttacksWhileClearing'
  >,
): readonly ITacticalCommand[] {
  return [
    ...(ctx?.activeUnitCanClearTurretJam ? [ClearTurretJamCommand] : []),
    ...(ctx?.activeUnitWeaponJams ?? []).map(clearWeaponJamCommand),
    ...(ctx?.activeUnitStealthArmorOrder
      ? [stealthArmorCommand(ctx.activeUnitStealthArmorOrder)]
      : []),
    ...(ctx?.activeUnitEquipmentOrders ?? []).map(equipmentCommand),
    ...(ctx?.activeUnitCharges ?? []).map(chargeCommand),
    ...(ctx?.activeUnitOrders ?? []).map((order) =>
      unitOrderCommand(
        order,
        ctx?.activeUnitAttacksWhileClearing,
        order === 'detonate' ? ctx?.activeUnitDetonation : undefined,
      ),
    ),
  ];
}

/** Each ECM, shutdown, startup or dodge order has this id followed by it. */
export const UNIT_ORDER_COMMAND = 'facing.order';

function unitOrderCommand(
  order: OfferedUnitOrder,
  attacksWhileClearing?: true,
  amount?: ICommandAmount,
): ITacticalCommand {
  const { label, detail } = unitOrderText(order, attacksWhileClearing);
  return {
    ...ClearTurretJamCommand,
    id: `${UNIT_ORDER_COMMAND}.${order}`,
    label,
    phaseConstraints: [
      GamePhase.Movement,
      GamePhase.WeaponAttack,
      GamePhase.PhysicalAttack,
    ],
    confirmationDetail: detail,
    confirmationAmount: amount,
    commit: (_ctx, troopers) => ({
      actionId: 'unit-order',
      payload: { order, ...(troopers !== undefined && { troopers }) },
    }),
  };
}

const CHARGE_COMMAND = `${UNIT_ORDER_COMMAND}.charge`;

/** One order for each charge; they stand in a `ChargeList`. */
export const isChargeCommand = ({ id }: ITacticalCommand): boolean =>
  id.startsWith(CHARGE_COMMAND);

function chargeCommand({
  charge,
  label,
  detail,
}: IChargeOrder): ITacticalCommand {
  const { hex, damage } = charge;
  return {
    ...ClearTurretJamCommand,
    id: `${CHARGE_COMMAND}.${hex.q},${hex.r}.${damage}`,
    label,
    confirmationDetail: detail,
    confirmationWords: CHARGE_QUESTION,
    commit: commitStaticAction('unit-order', {
      order: 'detonate-charges',
      charge,
    }),
  };
}

/** Each capacitor or damper order has this id followed by what it switches. */
export const SWITCH_EQUIPMENT_COMMAND = 'facing.switch-equipment';

const AMMO_DUMP_COMMAND = `${SWITCH_EQUIPMENT_COMMAND}.${ammoDumpOrderId('')}`;

/**
 * One order for each ammunition bin: too many to stand on the board. They sit
 * in the Orders panel, or in `AmmoDumpShelf` while the unit chooses its shots.
 */
export const isAmmoDumpCommand = ({ id }: ITacticalCommand): boolean =>
  id.startsWith(AMMO_DUMP_COMMAND);

/** Each gun's order has this id followed by the gun's. */
export const CLEAR_WEAPON_JAM_COMMAND = 'facing.clear-weapon-jam';

const IN_PLACE_TURN_DETAIL =
  "Turns one hexside in place and ends this unit's movement for the turn.";

const FacingRotateLeftCommand: ITacticalCommand = {
  id: 'facing.rotate-left',
  category: 'facing',
  label: 'Rotate Left',
  phaseConstraints: [GamePhase.Movement],
  requiresConfirmation: true,
  confirmationDetail: IN_PLACE_TURN_DETAIL,
  undoable: false,
  availability: activeUnitTurnAvailability,
  commit: commitStaticAction('facing-left'),
};

const FacingRotateRightCommand: ITacticalCommand = {
  id: 'facing.rotate-right',
  category: 'facing',
  label: 'Rotate Right',
  phaseConstraints: [GamePhase.Movement],
  requiresConfirmation: true,
  confirmationDetail: IN_PLACE_TURN_DETAIL,
  undoable: false,
  availability: activeUnitTurnAvailability,
  commit: commitStaticAction('facing-right'),
};

const FacingTorsoTwistCommand: ITacticalCommand = {
  id: 'facing.torso-twist',
  category: 'facing',
  label: 'Torso Twist',
  // Torso twist is a WeaponAttack-phase action in BattleTech — bipedal
  // mechs can re-aim their upper body without changing chassis facing.
  // The dock surfaces it during weapon attack and lets the engine
  // refuse for quadrupeds.
  phaseConstraints: [GamePhase.WeaponAttack],
  requiresConfirmation: false,
  undoable: true,
  availability: activeUnitTurnAvailability,
  commit: commitStaticAction('torso-twist', { direction: 'left' }),
};

/** Stays beside the composer, which drafts fire and not this order. */
const ClearTurretJamCommand: ITacticalCommand = {
  id: 'facing.clear-turret-jam',
  category: 'facing',
  label: CLEAR_TURRET_JAM_ORDER.label,
  phaseConstraints: [GamePhase.WeaponAttack],
  requiresConfirmation: true,
  confirmationDetail: CLEAR_TURRET_JAM_ORDER.detail,
  undoable: false,
  availability: activeUnitTurnAvailability,
  commit: commitStaticAction('clear-turret-jam'),
};

function clearWeaponJamCommand({
  weaponId,
  name,
}: IWeaponJamOrder): ITacticalCommand {
  const { label, detail } = clearWeaponJamOrder(name);
  return {
    ...ClearTurretJamCommand,
    id: `${CLEAR_WEAPON_JAM_COMMAND}.${weaponId}`,
    label,
    confirmationDetail: detail,
    commit: commitStaticAction('clear-weapon-jam', { weaponId }),
  };
}

function equipmentCommand({
  weaponId,
  on,
  label,
  detail,
  question,
}: IEquipmentOrder): ITacticalCommand {
  return {
    ...stealthArmorCommand(on ? 'on' : 'off'),
    id: `${SWITCH_EQUIPMENT_COMMAND}.${weaponId ?? 'blue-shield'}`,
    label,
    confirmationDetail: detail,
    confirmationWords: question,
    commit: commitStaticAction('switch-equipment', { weaponId, on }),
  };
}

function stealthArmorCommand(order: 'on' | 'off'): ITacticalCommand {
  const { label, detail } = stealthArmorOrder(order);
  return {
    id: 'facing.stealth-armor',
    category: 'facing',
    label,
    phaseConstraints: [
      GamePhase.Movement,
      GamePhase.WeaponAttack,
      GamePhase.PhysicalAttack,
    ],
    requiresConfirmation: true,
    confirmationDetail: detail,
    undoable: false,
    availability: activeUnitTurnAvailability,
    commit: commitStaticAction('switch-stealth-armor'),
  };
}
