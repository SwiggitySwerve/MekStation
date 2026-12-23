/**
 * The Radical Heat Sink System: what it cools, what a failed one does, and how
 * its run of consecutive turns winds down.
 */
import type {
  IRadicalHeatSinksCheckedPayload,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';

/** The order's `weaponId` on an `EquipmentSwitched` event. */
export const RADICAL_HEAT_SINKS_ORDER_ID = 'radical-heat-sinks';

/** 2d6 needed on the first to fifth turn in a row (TWRulesEquipment.java:139). */
const SUCCESS_TARGETS = [3, 5, 7, 10, 11] as const;
/** From the sixth turn no roll succeeds. */
const AUTOMATIC_FAILURE = 13;

export function radicalHeatSinkTarget(uses: number): number {
  return SUCCESS_TARGETS[uses - 1] ?? AUTOMATIC_FAILURE;
}

type Gear = Pick<
  IUnitGameState,
  | 'hasRadicalHeatSinks'
  | 'radicalHeatSinksOn'
  | 'radicalHeatSinksFailed'
  | 'criticalSlotManifest'
  | 'destroyedLocations'
>;

const isSystemSlot = (componentName: string): boolean =>
  componentName
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .includes('radicalheatsink');

/**
 * Mounted and lost: it failed, or a critical hit or a lost location took one
 * of its slots (Mounted.java:824,881).
 */
export function radicalHeatSinksDamaged(unit: Gear): boolean {
  if (unit.radicalHeatSinksFailed) return true;
  return Object.entries(unit.criticalSlotManifest ?? {}).some(
    ([location, entries]) =>
      entries.some(
        (entry) =>
          isSystemSlot(entry.componentName) &&
          (entry.destroyed ||
            unit.destroyedLocations?.some((lost) => lost === location)),
      ),
  );
}

/**
 * Extra heat sunk this turn while switched on: one point for each working heat
 * sink, single or double (HeatResolver.java:164-171,506).
 */
export function radicalHeatSinkCooling(
  unit: Gear,
  workingSinks: number,
): number {
  return unit.radicalHeatSinksOn && !radicalHeatSinksDamaged(unit)
    ? Math.max(0, workingSinks)
    : 0;
}

/**
 * Heat a damaged system adds each turn: 1, and 1 more when the unit fired
 * (HeatResolver.java:77,136).
 */
export function radicalHeatSinkDamageHeat(unit: Gear, fired: boolean): number {
  if (!unit.hasRadicalHeatSinks || !radicalHeatSinksDamaged(unit)) return 0;
  return fired ? 2 : 1;
}

/** This turn's failure roll of a switched on system; none for any other unit. */
export function rollRadicalHeatSinks(
  unit: IUnitGameState,
  roll2d6: () => number,
): IRadicalHeatSinksCheckedPayload | undefined {
  if (!unit.radicalHeatSinksOn || radicalHeatSinksDamaged(unit))
    return undefined;
  const uses = (unit.radicalHeatSinkUses ?? 0) + 1;
  const targetNumber = radicalHeatSinkTarget(uses);
  const roll = roll2d6();
  return {
    unitId: unit.id,
    uses,
    targetNumber,
    roll,
    failed: roll < targetNumber,
  };
}

/** The unit after the turn's roll; a failure destroys one slot of the system. */
export function withRadicalHeatSinksChecked(
  unit: IUnitGameState,
  { uses, failed }: IRadicalHeatSinksCheckedPayload,
): IUnitGameState {
  let destroyed = false;
  const manifest =
    failed && unit.criticalSlotManifest
      ? Object.fromEntries(
          Object.entries(unit.criticalSlotManifest).map(
            ([location, entries]) => [
              location,
              entries.map((entry) => {
                if (destroyed || !isSystemSlot(entry.componentName))
                  return entry;
                destroyed = true;
                return { ...entry, destroyed: true };
              }),
            ],
          ),
        )
      : unit.criticalSlotManifest;
  return {
    ...unit,
    radicalHeatSinkUses: uses,
    radicalHeatSinkUsed: true,
    ...(failed
      ? { radicalHeatSinksFailed: true, criticalSlotManifest: manifest }
      : {}),
  };
}

export function applyRadicalHeatSinksChecked(
  state: IGameState,
  payload: IRadicalHeatSinksCheckedPayload,
): IGameState {
  const unit = state.units[payload.unitId];
  if (!unit) return state;
  return {
    ...state,
    units: {
      ...state.units,
      [payload.unitId]: withRadicalHeatSinksChecked(unit, payload),
    },
  };
}

/**
 * The run as the next turn starts (Entity.java:8292-8310): a turn of use keeps
 * its count; a turn of rest takes 1 off, and 2 when it follows a turn of use.
 */
export function nextTurnRadicalHeatSinks(
  unit: IUnitGameState,
): Partial<IUnitGameState> {
  const switchedOff =
    unit.radicalHeatSinksOn === undefined ? {} : { radicalHeatSinksOn: false };
  if (unit.radicalHeatSinkUses === undefined) return switchedOff;
  if (unit.radicalHeatSinkUsed) {
    return {
      ...switchedOff,
      radicalHeatSinkUsed: false,
      radicalHeatSinkWentUp: true,
    };
  }
  return {
    ...switchedOff,
    radicalHeatSinkUses: Math.max(
      0,
      unit.radicalHeatSinkUses - (unit.radicalHeatSinkWentUp ? 2 : 1),
    ),
    radicalHeatSinkWentUp: false,
  };
}
