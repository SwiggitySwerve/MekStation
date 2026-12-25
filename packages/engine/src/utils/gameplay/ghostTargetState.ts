/**
 * How ghost target orders and rolls are written and folded, for a reader of
 * the log; giving and rolling them is `ghostTargetOrders.ts`.
 */
import type { IGameState, IUnitGameState } from '@/types/gameplay';
import type { IGhostTargetRolledPayload } from '@/types/gameplay/GameSessionStatusEvents';

import {
  GHOST_TARGET_CAP,
  type GhostTargetGear,
  type GhostTargetSwitch,
} from './electronicWarfare/ghostTargets';

/** An order's `weaponId`: `ghost:<gear>:<targetId>`, or no target for none. */
const PREFIX = 'ghost:';
/** The `weaponId` of the order that switches gear over: `ghost-gear:<gear>`. */
const SWITCH_PREFIX = 'ghost-gear:';

export function ghostTargetSwitchId(gear: GhostTargetSwitch): string {
  return `${SWITCH_PREFIX}${gear}`;
}

export function ghostTargetSwitch(
  weaponId: string | undefined,
): string | undefined {
  return weaponId?.startsWith(SWITCH_PREFIX)
    ? weaponId.slice(SWITCH_PREFIX.length)
    : undefined;
}

export const GHOST_TARGET_GEAR_NAME: Readonly<Record<string, string>> = {
  ecm: 'ECM Suite',
  console: 'Command Console',
  comms: 'Communications',
};

export function ghostTargetOrderId(
  gear: GhostTargetGear,
  targetId = '',
): string {
  return `${PREFIX}${gear}:${targetId}`;
}

/** The gear and target of a ghost target order; undefined for any other. */
export function ghostTargetOrder(
  weaponId: string | undefined,
): { readonly gear: string; readonly targetId: string | null } | undefined {
  if (!weaponId?.startsWith(PREFIX)) return undefined;
  const [gear = '', ...target] = weaponId.slice(PREFIX.length).split(':');
  return { gear, targetId: target.join(':') || null };
}

/** Folds an order: the target named, or null for none. */
export function withGhostTargetOrder(
  unit: IUnitGameState,
  { gear, targetId }: NonNullable<ReturnType<typeof ghostTargetOrder>>,
): IUnitGameState {
  return {
    ...unit,
    ghostTargetOrders: { ...unit.ghostTargetOrders, [gear]: targetId },
  };
}

/** Folds a switch; it takes effect next turn (Entity.java:14765-14790). */
export function withGhostTargetSwitch(
  unit: IUnitGameState,
  gear: string,
  on: boolean,
): IUnitGameState {
  return {
    ...unit,
    pendingGhostTargetSwitches: {
      ...unit.ghostTargetSwitches,
      ...unit.pendingGhostTargetSwitches,
      [gear]: on,
    },
  };
}

/** What a ghost target order reads as in the event log. */
export function ghostTargetOrderText(
  targetId: string | null,
  nameOf: (unitId: string) => string,
): string {
  return targetId === null
    ? 'makes no ghost target'
    : `aims a ghost target at ${nameOf(targetId)}`;
}

/** Folds a roll: the order is done, and a success counts for this turn. */
export function applyGhostTargetRolled(
  state: IGameState,
  payload: IGhostTargetRolledPayload,
): IGameState {
  const { unitId, gear, targetId, protects, result, jamsItself } = payload;
  const units = { ...state.units };
  const change = (
    id: string,
    changed: (unit: IUnitGameState) => Partial<IUnitGameState>,
  ): void => {
    const unit = units[id];
    if (unit) units[id] = { ...unit, ...changed(unit) };
  };
  const oneMore = (held = 0) => Math.min(GHOST_TARGET_CAP, held + 1);
  change(unitId, ({ ghostTargetOrders, ghostTargetJamming }) => ({
    ghostTargetOrders: { ...ghostTargetOrders, [gear]: null },
    ...(jamsItself ? { ghostTargetJamming: oneMore(ghostTargetJamming) } : {}),
  }));
  if (result === 'success')
    change(targetId, ({ ghostTargetCover, ghostTargetJamming }) =>
      protects
        ? { ghostTargetCover: oneMore(ghostTargetCover) }
        : { ghostTargetJamming: oneMore(ghostTargetJamming) },
    );
  return { ...state, units };
}

/**
 * Ghost targets last one turn (Entity.java:8218-8220), and gear switched over
 * makes them from the next.
 */
export function nextTurnGhostTargets(unit: IUnitGameState): IUnitGameState {
  if (
    unit.ghostTargetOrders === undefined &&
    unit.ghostTargetCover === undefined &&
    unit.ghostTargetJamming === undefined &&
    unit.pendingGhostTargetSwitches === undefined
  )
    return unit;
  const {
    ghostTargetOrders: _orders,
    ghostTargetCover: _cover,
    ghostTargetJamming: _jamming,
    pendingGhostTargetSwitches: ordered,
    ...rest
  } = unit;
  return ordered ? { ...rest, ghostTargetSwitches: ordered } : rest;
}
