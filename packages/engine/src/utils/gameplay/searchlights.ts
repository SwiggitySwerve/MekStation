/**
 * Searchlights in a battle fought in the dark. MegaMek 48fcb2f64: every
 * 'Mech and vehicle has one (Mek.java:7371, Tank.java:3251), as does any unit
 * with the quirk (TWGameManager.java:26439) or a mounted light
 * (Entity.java:12543-12550). Lights start on (TWGameManager.java:1598-1615),
 * a unit with its light on is lit, and it may light up an enemy for a phase
 * (SearchlightAttackAction.java:80-168).
 *
 * Only a battle whose opening carries `searchlights` has any of this, so a
 * battle recorded earlier plays and replays as it did.
 *
 * One difference from MegaMek: a shot declared before the light keeps the
 * number it was declared with, where MegaMek counts a declared light for
 * every shot of the phase (AbstractAttackAction.java:152-162).
 */
import type {
  IGameConfig,
  IGameCreatedPayload,
  IGameState,
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay';
import type {
  IEquipmentSwitchedPayload,
  ISearchlightCheckedPayload,
} from '@/types/gameplay/GameSessionStatusEvents';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { SEARCHLIGHT_LIGHTS } from './environmentalModifiers';
import { withBattleQuirks } from './quirkModifiers/battleQuirks';
import { hasQuirk } from './quirkModifiers/catalog';

/** The `weaponId` of the order that switches a unit's own light. */
export const SEARCHLIGHT_ORDER_ID = 'searchlight';
/** The `weaponId` of a light-up order: `light:<targetId>`. */
const LIGHT_UP_PREFIX = 'light:';

const VEHICLE_TYPES: ReadonlySet<string> = new Set([
  UnitType.VEHICLE,
  UnitType.VTOL,
  UnitType.SUPPORT_VEHICLE,
]);

/** 'Mechs and vehicles carry a light without mounting or quirk. */
export function lightsByItself(unitType: string | undefined): boolean {
  return (
    isBattleMechLikeUnitType(unitType) || VEHICLE_TYPES.has(unitType ?? '')
  );
}

/** What the opening of a new battle records about searchlights. */
export function searchlightOpening(
  config: Pick<IGameConfig, 'environmentalConditions'>,
): { readonly searchlights?: true } {
  const light = config.environmentalConditions?.light;
  // Older setups said dawn for dusk and night for a full moon.
  const dusk = light === 'dusk' || light === 'dawn';
  return dusk || (light && SEARCHLIGHT_LIGHTS.has(light))
    ? { searchlights: true }
    : {};
}

/** Every light of a dark battle starts on. */
export function withSearchlights(
  states: Record<string, IUnitGameState>,
  { searchlights, units, config }: IGameCreatedPayload,
): Record<string, IUnitGameState> {
  if (!searchlights) return states;
  const next = { ...states };
  for (const recorded of units) {
    const unit = withBattleQuirks(recorded, config?.optionalRules);
    const state = next[unit.id];
    if (state && carriesSearchlight(unit))
      next[unit.id] = { ...state, searchlight: 'on' };
  }
  return next;
}

export function carriesSearchlight(
  unit: Pick<
    IGameUnit,
    'unitType' | 'vehicleInit' | 'unitQuirks' | 'hasSearchlight'
  >,
): boolean {
  return (
    unit.vehicleInit !== undefined ||
    lightsByItself(unit.unitType) ||
    unit.hasSearchlight === true ||
    hasQuirk(unit.unitQuirks ?? [], 'searchlight')
  );
}

/** Lit by its own light, or by another's for this phase. */
export function isLit(
  unit: Pick<IUnitGameState, 'searchlight' | 'isIlluminated'>,
): boolean {
  return unit.searchlight === 'on' || unit.isIlluminated === true;
}

/** Another's light lasts for one phase (TWGameManager.java:1616-1618). */
export function withoutSearchlightGlare<
  T extends Pick<IUnitGameState, 'isIlluminated'>,
>(unit: T): T {
  if (unit.isIlluminated === undefined) return unit;
  const { isIlluminated: _, ...rest } = unit;
  return rest as T;
}

export function withoutSearchlightGlareIn(state: IGameState): IGameState {
  if (!Object.values(state.units).some((unit) => unit.isIlluminated))
    return state;
  return {
    ...state,
    units: Object.fromEntries(
      Object.entries(state.units).map(([id, unit]) => [
        id,
        withoutSearchlightGlare(unit),
      ]),
    ),
  };
}

/** The order id that lights up a target. */
export function lightUpOrderId(targetId: string): string {
  return `${LIGHT_UP_PREFIX}${targetId}`;
}

/** The target of a light-up order; undefined for any other order. */
export function lightUpTargetOf(
  weaponId: string | undefined,
): string | undefined {
  return weaponId?.startsWith(LIGHT_UP_PREFIX)
    ? weaponId.slice(LIGHT_UP_PREFIX.length)
    : undefined;
}

export function isSearchlightOrder(weaponId: string | undefined): boolean {
  return (
    weaponId === SEARCHLIGHT_ORDER_ID || lightUpTargetOf(weaponId) !== undefined
  );
}

/**
 * The units a beam lit, where hidden information keeps the lighter or the
 * order from the viewer. An order without a `weaponId` that lit nobody is the
 * Blue Shield's.
 */
export function litByUntoldOrder({
  unitId,
  weaponId,
  litUnitIds = [],
}: Partial<IEquipmentSwitchedPayload>): readonly string[] | undefined {
  const untold = !unitId || weaponId === undefined;
  return untold && litUnitIds.length > 0 ? litUnitIds : undefined;
}

/** Folds an EquipmentSwitched event that carries a searchlight order. */
export function applySearchlightOrder(
  state: IGameState,
  { unitId, weaponId, on, litUnitIds = [] }: IEquipmentSwitchedPayload,
): IGameState {
  const units = { ...state.units };
  if (weaponId === SEARCHLIGHT_ORDER_ID) {
    const unit = units[unitId];
    if (!unit?.searchlight || unit.searchlight === 'destroyed') return state;
    units[unitId] = { ...unit, searchlight: on ? 'on' : 'off' };
  } else {
    for (const id of litUnitIds) {
      const unit = units[id];
      if (unit) units[id] = { ...unit, isIlluminated: true };
    }
  }
  return { ...state, units };
}

export function applySearchlightChecked(
  state: IGameState,
  { unitId, destroyed }: ISearchlightCheckedPayload,
): IGameState {
  const unit = state.units[unitId];
  if (!unit || !destroyed) return state;
  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: { ...unit, searchlight: 'destroyed' },
    },
  };
}

/** What a searchlight order reads as in the event log. */
export function searchlightOrderText(
  weaponId: string,
  on: boolean,
  nameOf: (unitId: string) => string,
): string {
  return weaponId === SEARCHLIGHT_ORDER_ID
    ? `switches its searchlight ${on ? 'on' : 'off'}`
    : `lights up ${nameOf(lightUpTargetOf(weaponId) ?? '')}`;
}
