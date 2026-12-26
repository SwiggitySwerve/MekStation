/**
 * The orders that charge a PPC capacitor, switch a Blue Shield or vibroblade,
 * or turn a directional torso mount.
 */
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';
import {
  GameEventType,
  GamePhase,
  GameStatus,
  type IAttackDeclaredPayload,
  type IEquipmentOrder,
  type IGameEvent,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  type IBlueShieldCheckedPayload,
  ammoDumpOrderId,
  CREW_SWAP_ORDER_ID,
  RADICAL_HEAT_SINKS_ORDER_ID,
  vibrobladeOrderId,
  shieldOrderId,
  type ShieldMode,
} from '@/types/gameplay/GameSessionStatusEvents';
import { plural } from '@/utils/formatting/plural';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import type { DiceRoller } from './diceTypes';
import type { IOrderLog } from './orderLog';

import { ammoFeedOrders } from './ammoFeedChoice';
import { isCoolantPodBin } from './ammoTracking/state';
import { armFlipOrders } from './armFlip';
import { getLiveWeaponLegality } from './attackLegality';
import { bloodStalkerOrders } from './bloodStalker';
import { coolantPodOrders } from './coolantPods';
import { crewSwapOrders } from './crewSeats';
import { mountOrders } from './directionalTorsoMounts';
import { createEventBase } from './gameEvents/base';
import { createCriticalHitResolvedEvent } from './gameEvents/statusCritical';
import {
  getActivePhaseUnitId,
  isActivationComplete,
  PHASE_LOCK_EVENTS,
} from './gameSessionActivation';
import { appendEvent } from './gameSessionEvents';
import { rollRadicalHeatSinks } from './gameState/radicalHeatSinks';
import {
  blueShieldActive,
  blueShieldIntact,
  holdsCharge,
  ppcCapacitorMounts,
  VIBROBLADE_ARMS,
  workingVibroblade,
} from './gameState/switchedEquipmentState';
import {
  ghostTargetOrders,
  ghostTargetSwitchOrders,
} from './ghostTargetOrders';
import { ghostTargetOrder } from './ghostTargetState';
import {
  radicalHeatSinksDamaged,
  radicalHeatSinkTarget,
} from './radicalHeatSinks';
import { litByOrder, searchlightOrders } from './searchlightOrders';
import { armShields, shieldCapacity } from './shields';
import { getUnitOperability } from './unitOperability';

const LOCATION_LABEL: Readonly<Record<string, string>> = {
  head: 'Head',
  center_torso: 'Center Torso',
  left_torso: 'Left Torso',
  right_torso: 'Right Torso',
  left_arm: 'Left Arm',
  right_arm: 'Right Arm',
  left_leg: 'Left Leg',
  right_leg: 'Right Leg',
  TURRET: 'Turret',
  NOSE: 'Nose',
  body: 'Body',
};

/** The weapons the unit has given a target this turn. */
function declaredWeaponIds(
  { currentState, events }: IOrderLog,
  unitId: string,
): readonly string[] {
  return events
    .filter(
      (event) =>
        event.turn === currentState.turn &&
        event.type === GameEventType.AttackDeclared,
    )
    .map((event) => event.payload as IAttackDeclaredPayload)
    .filter(({ attackerId }) => attackerId === unitId)
    .flatMap(({ weapons }) => weapons ?? []);
}

function capacitorOrders(
  log: IOrderLog,
  unit: IUnitGameState,
): readonly IEquipmentOrder[] {
  const declared = declaredWeaponIds(log, unit.id);
  return ppcCapacitorMounts(unit).flatMap(
    ({ weaponId, location, working }): IEquipmentOrder[] => {
      const charge = unit.ppcCapacitors?.[weaponId];
      // A charging PPC cannot fire, so ask about the gun without its charge.
      const usable = getLiveWeaponLegality(
        { id: weaponId, location },
        { ...unit, ppcCapacitors: undefined },
      ).legal;
      if (!working || !usable || charge === 'fired') return [];
      const on = charge === undefined || charge === 'discharging';
      if (charge === undefined && declared.includes(weaponId)) return [];
      return [
        {
          weaponId,
          on,
          label: `${on ? 'Charge PPC Capacitor' : 'PPC Capacitor Off'} (${LOCATION_LABEL[location] ?? location})`,
          detail: on
            ? 'The PPC cannot fire this turn. Makes 5 heat a turn; the charged shot does 5 more damage.'
            : charge === 'charging'
              ? 'Stops charging.'
              : 'The charge is let go when the turn ends.',
        },
      ];
    },
  );
}

function vibrobladeOrders(unit: IUnitGameState): readonly IEquipmentOrder[] {
  return VIBROBLADE_ARMS.flatMap((location): IEquipmentOrder[] => {
    const blade = workingVibroblade(unit, location);
    if (!blade) return [];
    const on = !blade.active;
    return [
      {
        weaponId: vibrobladeOrderId(location),
        on,
        label: `Vibroblade ${on ? 'On' : 'Off'} (${LOCATION_LABEL[location]})`,
        detail: `${LOCATION_LABEL[location]}. ${
          on
            ? `Hits for ${blade.damage} at once. Makes ${blade.heat} heat a turn while on.`
            : 'Swings as a sword again.'
        }`,
        question: {
          title: `Turn ${on ? 'On' : 'Off'} Vibroblade?`,
          confirm: `Turn ${on ? 'On' : 'Off'}`,
          harmless: true,
        },
      },
    ];
  });
}

function radicalHeatSinkOrders(
  unit: IUnitGameState,
): readonly IEquipmentOrder[] {
  // Only a 'Mech's heat phase counts its working sinks here.
  if (
    !unit.hasRadicalHeatSinks ||
    unit.combatState !== undefined ||
    radicalHeatSinksDamaged(unit)
  )
    return [];
  const on = !unit.radicalHeatSinksOn;
  const target = radicalHeatSinkTarget((unit.radicalHeatSinkUses ?? 0) + 1);
  return [
    {
      weaponId: RADICAL_HEAT_SINKS_ORDER_ID,
      on,
      label: `Radical Heat Sinks ${on ? 'On' : 'Off'}`,
      detail: on
        ? `Each heat sink takes 1 more heat this turn. ${target > 12 ? 'The system is sure to fail.' : `The system holds on a roll of ${target} or more.`}`
        : "Cancels this turn's extra cooling.",
    },
  ];
}

const SHIELD_DETAIL: Readonly<Record<ShieldMode, string>> = {
  none: 'Out of the way: +1 to hit with weapons in that arm.',
  active:
    'Stops fire on that side. No weapon fire from that side and no punch with that arm.',
  passive: 'At the side: +2 to hit with that arm and side torso.',
};

const SHIELD_LABEL: Readonly<Record<ShieldMode, string>> = {
  none: 'Lower Shield',
  active: 'Raise Shield',
  passive: 'Hold Shield at Side',
};

/** The other two ways to hold each shield that still has capacity. */
function shieldOrders(unit: IUnitGameState): readonly IEquipmentOrder[] {
  return armShields(unit).flatMap((shield): IEquipmentOrder[] => {
    if (shieldCapacity(unit, shield) === 0) return [];
    const held = unit.shieldModes?.[shield.arm] ?? 'none';
    return (['none', 'active', 'passive'] as const)
      .filter((mode) => mode !== held)
      .map((mode) => ({
        weaponId: shieldOrderId(shield.arm, mode),
        on: true,
        label: `${SHIELD_LABEL[mode]} (${LOCATION_LABEL[shield.arm]})`,
        detail: SHIELD_DETAIL[mode],
      }));
  });
}

/**
 * One order for each loaded bin of a 'Mech or vehicle that is not already
 * dumping.
 */
function ammoDumpOrders(unit: IUnitGameState): readonly IEquipmentOrder[] {
  // The rear hit that sets a dumping bin off is played for these two only.
  const vehicle = unit.combatState?.kind === 'vehicle';
  if (unit.combatState !== undefined && !vehicle) return [];
  // MoveStep.java:3915-3930: no run or jump, which a vehicle calls flanking.
  const limit = vehicle
    ? 'no flanking or jumping, no fire from this bin, and a rear hit explodes it.'
    : 'no running or jumping, no fire from this bin, and a rear torso hit explodes it.';
  return Object.values(usableAmmo(unit) ?? {}).flatMap(
    (bin): IEquipmentOrder[] => {
      // A one-shot round is part of its launcher, and a coolant pod is no
      // ammunition bin (AmmoType.java:17210).
      if (
        bin.weaponId !== undefined ||
        isCoolantPodBin(bin) ||
        bin.dump === 'dumping' ||
        bin.remainingRounds <= 0
      )
        return [];
      const on = bin.dump === undefined;
      const location = LOCATION_LABEL[bin.location.toLowerCase()];
      const type = getWeaponData(bin.weaponType)?.name ?? bin.weaponType;
      const name = `${type}, ${location ?? bin.location}, ${plural(bin.remainingRounds, 'round')}`;
      return [
        {
          weaponId: ammoDumpOrderId(bin.binId),
          on,
          label: `${on ? 'Dump Ammunition' : 'Keep Ammunition'} (${name})`,
          detail: on
            ? `Dumps through the next turn: ${limit}`
            : 'Takes back the order to dump it.',
        },
      ];
    },
  );
}

/**
 * What the unit may be told to switch in its activation, which the caller
 * establishes. The damper needs to be whole; a burned out one is gone for the
 * battle.
 */
function activationOrders(
  log: IOrderLog,
  unitId: string,
): readonly IEquipmentOrder[] {
  const { phase, status, units } = log.currentState;
  const unit = units[unitId];
  if (
    !unit ||
    status !== GameStatus.Active ||
    PHASE_LOCK_EVENTS[phase] === undefined ||
    !getUnitOperability(unit).canAct ||
    isActivationComplete(unit)
  )
    return [];
  // Until that is settled nothing else is ordered.
  const ghosts = ghostTargetOrders(log, unit);
  if (ghosts.length > 0) return ghosts;
  const shield: IEquipmentOrder[] = [];
  if (
    unit.hasBlueShield &&
    !unit.blueShieldBurnedOut &&
    blueShieldIntact(unit)
  ) {
    const on = !(unit.pendingBlueShieldOn ?? unit.blueShieldOn === true);
    shield.push({
      on,
      label: on ? 'Blue Shield On' : 'Blue Shield Off',
      detail: 'Takes effect next turn.',
    });
  }
  // Mounts, arms and feeds are ordered in the weapon phase, before the fire
  // they change.
  const declared = declaredWeaponIds(log, unit.id);
  const aiming =
    phase === GamePhase.WeaponAttack
      ? [
          ...mountOrders(unit, declared),
          ...armFlipOrders(unit, declared),
          ...ammoFeedOrders(unit, declared),
          ...bloodStalkerOrders(log, unit, declared),
        ]
      : [];
  return [
    ...searchlightOrders(log, unit),
    ...ghostTargetSwitchOrders(log.currentState, unit),
    ...shield,
    ...radicalHeatSinkOrders(unit),
    ...coolantPodOrders(unit),
    ...ammoDumpOrders(unit),
    ...shieldOrders(unit),
    ...capacitorOrders(log, unit),
    ...vibrobladeOrders(unit),
    ...crewSwapOrders(unit),
    ...aiming,
  ];
}

/** What the unit may be told to switch now: in its own activation. */
export function equipmentOrders(
  session: IGameSession | null | undefined,
  unitId: string | null | undefined,
): readonly IEquipmentOrder[] {
  if (!session || !unitId || getActivePhaseUnitId(session) !== unitId)
    return [];
  return activationOrders(session, unitId);
}

export function mayOrderEquipmentSwitch(
  session: IGameSession,
  unitId: string,
  on: boolean,
  weaponId?: string,
): boolean {
  return equipmentOrders(session, unitId).some(
    (order) => order.on === on && order.weaponId === weaponId,
  );
}

/**
 * The event that records the order of a unit that has its activation, or
 * undefined when it may not be given.
 */
export function equipmentSwitchedEvent(
  log: IOrderLog,
  unitId: string,
  on: boolean,
  weaponId?: string,
): IGameEvent | undefined {
  const allowed = activationOrders(log, unitId).some(
    (order) => order.on === on && order.weaponId === weaponId,
  );
  if (!allowed) return undefined;
  const { turn, phase } = log.currentState;
  const litUnitIds = litByOrder(log, unitId, weaponId);
  return {
    ...createEventBase(
      log.id,
      log.events.length,
      GameEventType.EquipmentSwitched,
      turn,
      phase,
      unitId,
    ),
    // Only the roll tells the other side of a ghost target, and nothing tells
    // it of a swap of seats that is still to come (Crew.java:1883).
    ...(ghostTargetOrder(weaponId) || weaponId === CREW_SWAP_ORDER_ID
      ? { visibility: 'actor-only' as const }
      : {}),
    payload: {
      unitId,
      on,
      ...(weaponId ? { weaponId } : {}),
      ...(litUnitIds ? { litUnitIds } : {}),
    },
  };
}

/** The session with the order recorded, or unchanged if it may not be given. */
export function orderEquipmentSwitch(
  session: IGameSession,
  unitId: string,
  on: boolean,
  weaponId?: string,
): IGameSession {
  if (getActivePhaseUnitId(session) !== unitId) return session;
  const event = equipmentSwitchedEvent(session, unitId, on, weaponId);
  return event ? appendEvent(session, event) : session;
}

/**
 * The event that destroys a charged PPC whose attack roll is a 2, or undefined
 * when nothing is lost (PPCHandler.java:226-232, TWRulesWeapons.java:150-170).
 */
export function chargedPpcLossEvent(
  log: IOrderLog,
  unitId: string,
  weaponId: string,
  attackRoll: number,
): IGameEvent | undefined {
  const unit = log.currentState.units[unitId];
  if (!unit || attackRoll !== 2 || !holdsCharge(unit.ppcCapacitors?.[weaponId]))
    return undefined;
  const slot =
    Object.entries(unit.criticalSlotManifest ?? {})
      .flatMap(([location, entries]) =>
        entries.map((entry) => ({ ...entry, location })),
      )
      .find((entry) => entry.weaponId === weaponId && !entry.destroyed) ??
    (unit.capacitorWeaponIds?.includes(weaponId)
      ? {
          location: unit.weaponLocationById?.[weaponId] ?? '',
          slotIndex: 0,
          componentName: 'PPC',
        }
      : undefined);
  if (!slot) return undefined;
  return createCriticalHitResolvedEvent({
    gameId: log.id,
    sequence: log.events.length,
    turn: log.currentState.turn,
    phase: GamePhase.WeaponAttack,
    unitId,
    location: slot.location,
    slotIndex: slot.slotIndex,
    componentType: 'weapon',
    componentName: slot.componentName,
    effect: 'PPC capacitor failure',
    destroyed: true,
    weaponId,
  });
}

/** The session with a charged PPC lost to an attack roll of 2. */
export function loseChargedPpcOnTwo<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  weaponId: string,
  attackRoll: number,
): Log {
  const event = chargedPpcLossEvent(session, unitId, weaponId, attackRoll);
  return event ? appendEvent(session, event) : session;
}

/** Roll for a switched on Radical Heat Sink System in the heat phase. */
export function checkRadicalHeatSinks(
  session: IGameSession,
  unitId: string,
  diceRoller: DiceRoller,
): IGameSession {
  const unit = session.currentState.units[unitId];
  const payload = unit && rollRadicalHeatSinks(unit, () => diceRoller().total);
  if (!payload) return session;
  return appendEvent(session, {
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.RadicalHeatSinksChecked,
      session.currentState.turn,
      GamePhase.Heat,
      unitId,
    ),
    payload,
  });
}

/**
 * Count a turn of an active damper and, from the sixth on, roll 2d6 against
 * turns - 3 for it to hold (TWGameManager.java:18020,
 * TWRulesEquipment.java:124). Aircraft never roll. The roll ends the turn,
 * where MegaMek rolls as the next one starts. Undefined without an active
 * damper.
 */
export function rollBlueShield(
  unit: IUnitGameState,
  roll2d6: () => number,
): IBlueShieldCheckedPayload | undefined {
  if (!blueShieldActive(unit)) return undefined;
  const turnsUsed = (unit.blueShieldTurns ?? 0) + 1;
  const rolls =
    turnsUsed >= 6 &&
    unit.pendingBlueShieldOn !== false &&
    unit.combatState?.kind !== 'aero';
  const targetNumber = turnsUsed - 3;
  const roll = rolls ? roll2d6() : undefined;
  return {
    unitId: unit.id,
    turnsUsed,
    ...(roll === undefined ? {} : { targetNumber, roll }),
    burnedOut: roll !== undefined && roll < targetNumber,
  };
}

/** The session with the damper's turn counted and rolled for. */
export function checkBlueShield(
  session: IGameSession,
  unitId: string,
  diceRoller: DiceRoller,
): IGameSession {
  const unit = session.currentState.units[unitId];
  const payload = unit && rollBlueShield(unit, () => diceRoller().total);
  if (!payload) return session;
  return appendEvent(session, {
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.BlueShieldChecked,
      session.currentState.turn,
      GamePhase.Heat,
      unitId,
    ),
    payload,
  });
}
