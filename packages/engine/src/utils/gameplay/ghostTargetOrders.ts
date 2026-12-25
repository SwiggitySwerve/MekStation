/**
 * The ghost targets a unit names before anyone fires, and the rolls that make
 * them (MegaMek 48fcb2f64 GhostTargetHelper.java). The rule itself is
 * `electronicWarfare/ghostTargets.ts`.
 */
import type {
  IEquipmentOrder,
  IGameSession,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';
import type { IGhostTargetRolledPayload } from '@/types/gameplay/GameSessionStatusEvents';

import { DEFAULT_GUNNERY, DEFAULT_PILOTING } from '@/constants/PilotConstants';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';

import type { D6Roller } from './diceTypes';
import type { IOrderLog } from './orderLog';

import { roll2d6 } from './diceTypes';
import { intactECMSuites, isStealthArmorActive } from './electronicWarfare';
import {
  GHOST_TARGET_CAP,
  ghostTargetSwitches,
  isJammedInPlace,
  isPlatoon,
  openGhostTargetGear,
  seesThroughGhostTargets,
  type GhostTargetGear,
} from './electronicWarfare/ghostTargets';
import { createEventBase } from './gameEvents/base';
import { getPhaseActivationOrder } from './gameSessionActivation';
import { appendEvent } from './gameSessionEvents';
import {
  GHOST_TARGET_GEAR_NAME,
  ghostTargetOrderId,
  ghostTargetSwitchId,
} from './ghostTargetState';
import { hexDistance } from './hexMath';
import { enemiesKnownTo, orderNames } from './orderSight';
import { getUnitOperability } from './unitOperability';

/** GhostTargetHelper.java:112-119. */
const RANGE = 6;
/** GhostTargetHelper.java:232-239. */
const SKILL_MODIFIER = 3;

function canBeTargeted(
  source: IUnitGameState,
  target: IUnitGameState | undefined,
): target is IUnitGameState {
  return (
    target !== undefined &&
    getUnitOperability(target).onField &&
    !isPlatoon(target) &&
    hexDistance(source.position, target.position) <= RANGE
  );
}

/** Communications and a vehicle's console, over to ghost targets or back. */
export function ghostTargetSwitchOrders(
  { ghostTargets }: IGameState,
  unit: IUnitGameState,
): readonly IEquipmentOrder[] {
  if (!ghostTargets) return [];
  const set = unit.pendingGhostTargetSwitches ?? unit.ghostTargetSwitches;
  return ghostTargetSwitches(unit).map((gear) => {
    const on = set?.[gear] !== true;
    const loses =
      gear === 'comms' ? ', but gives its side no initiative bonus' : '';
    return {
      weaponId: ghostTargetSwitchId(gear),
      on,
      label: `${GHOST_TARGET_GEAR_NAME[gear]}: Ghost Targets ${on ? 'On' : 'Off'}`,
      detail: on
        ? `From next turn it makes a ghost target each turn${loses}.`
        : 'From next turn it makes none.',
    };
  });
}

/** Whom the unit may protect or jam, for each piece of gear still open. */
export function ghostTargetOrders(
  log: IOrderLog,
  unit: IUnitGameState,
): readonly IEquipmentOrder[] {
  const open = openGhostTargetGear(log.currentState, unit);
  if (open.length === 0) return [];
  const friends = Object.values(log.currentState.units).filter(
    ({ id, side }) => side === unit.side && id !== unit.id,
  );
  const targets = [unit, ...friends, ...enemiesKnownTo(log, unit)].filter(
    (target) => canBeTargeted(unit, target),
  );
  const names = orderNames(log, targets);
  // Each piece of gear is asked for in turn.
  return open.slice(0, 1).flatMap((gear) => {
    const from = open.length > 1 ? ` (${GHOST_TARGET_GEAR_NAME[gear]})` : '';
    return [
      ...targets.map(({ id, side }, index) => ({
        weaponId: ghostTargetOrderId(gear, id),
        on: true,
        label:
          id === unit.id
            ? `Protect Itself${from}`
            : `${side === unit.side ? 'Protect' : 'Jam'} ${names[index]}${from}`,
        detail:
          side === unit.side
            ? 'If its ghost target roll succeeds, attacks at that unit get +1 to hit this turn.'
            : "If its ghost target roll succeeds, that unit's attacks get +1 to hit this turn.",
      })),
      {
        weaponId: ghostTargetOrderId(gear),
        on: true,
        label: `No Ghost Target${from}`,
        detail: 'Goes on without one.',
      },
    ];
  });
}

/** The session with every ghost target the unit still has to name done without. */
export function passGhostTargets(
  session: IGameSession,
  unitId: string,
): IGameSession {
  const { currentState } = session;
  return openGhostTargetGear(currentState, currentState.units[unitId]).reduce(
    (next, gear) =>
      appendEvent(next, {
        ...createEventBase(
          next.id,
          next.events.length,
          GameEventType.EquipmentSwitched,
          currentState.turn,
          currentState.phase,
          unitId,
        ),
        visibility: 'actor-only',
        payload: { unitId, on: true, weaponId: ghostTargetOrderId(gear) },
      }),
    session,
  );
}

/** The one roll of a ghost target (GhostTargetHelper.java:205-330). */
function rolled(
  state: IGameState,
  source: IUnitGameState,
  gear: GhostTargetGear,
  targetId: string,
  d6Roller: D6Roller,
): IGhostTargetRolledPayload {
  const target = state.units[targetId];
  const protects = target?.side === source.side;
  const named = { unitId: source.id, gear, targetId, protects };
  if (!canBeTargeted(source, target)) return { ...named, result: 'lapsed' };
  if (isJammedInPlace(state, source)) return { ...named, result: 'suppressed' };
  // Battle armor's piloting is its Anti-'Mech skill.
  const skill =
    source.combatState?.kind === 'proto'
      ? (source.gunnery ?? DEFAULT_GUNNERY)
      : (source.piloting ?? DEFAULT_PILOTING);
  const targetNumber = skill + SKILL_MODIFIER;
  const roll = roll2d6(d6Roller).total;
  const checked = { ...named, targetNumber, roll };
  if (roll < targetNumber) return { ...checked, result: 'failed' };
  // An Angel suite under the unit's own stealth armor jams the unit too.
  const jamsItself =
    gear === 'ecm' &&
    isStealthArmorActive(source) &&
    intactECMSuites(source).some(({ type }) => type === 'angel');
  const held =
    (protects ? target.ghostTargetCover : target.ghostTargetJamming) ?? 0;
  return {
    ...checked,
    result:
      !protects && seesThroughGhostTargets(state, target)
        ? 'immune'
        : held >= GHOST_TARGET_CAP
          ? 'capped'
          : 'success',
    ...(jamsItself ? { jamsItself: true as const } : {}),
  };
}

/**
 * Once every unit has named its ghost targets, the session with all of them
 * rolled for (TWPhaseEndManager.java:179-186). Anything else is unchanged, so
 * it may follow every command.
 */
export function withGhostTargetRolls(
  session: IGameSession,
  d6Roller: D6Roller,
): IGameSession {
  const { currentState } = session;
  if (!currentState.ghostTargets) return session;
  const waiting = (id: string) =>
    Object.entries(currentState.units[id]?.ghostTargetOrders ?? {}).flatMap(
      ([gear, targetId]) => (targetId ? [{ id, gear, targetId }] : []),
    );
  if (!Object.keys(currentState.units).some((id) => waiting(id).length > 0))
    return session;
  const order = getPhaseActivationOrder(session);
  if (
    order.some(
      (id) => openGhostTargetGear(currentState, currentState.units[id]).length,
    )
  )
    return session;
  return order
    .flatMap(waiting)
    .reduce((next, { id, gear, targetId }): IGameSession => {
      const state = next.currentState;
      const source = state.units[id];
      if (!source) return next;
      return appendEvent(next, {
        ...createEventBase(
          next.id,
          next.events.length,
          GameEventType.GhostTargetRolled,
          state.turn,
          state.phase,
          id,
        ),
        payload: rolled(
          state,
          source,
          gear as GhostTargetGear,
          targetId,
          d6Roller,
        ),
      });
    }, session);
}
