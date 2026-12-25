/** An EMP mine: what sets it off and what it does. `mineEntry` calls it. */
import type {
  IHexCoordinate,
  IRepresentedMinefieldState,
  IUnitGameState,
} from '@/types/gameplay';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { hexEquals } from '@/utils/gameplay/hexMath';
import { roll2d6 } from '@/utils/gameplay/hitLocation';
import { getUnitLifecycle } from '@/utils/gameplay/unitOperability';
import { entryAt } from '@/utils/indexed';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import type { IMineHost } from './mineEntry';

import { minefieldAfterDetonation } from './mineState';

/** Heavier units are immune to EMP (EMPMineEffectResolver.java:196-211). */
const EMP_IMMUNE_ABOVE_TONS = 200;

/**
 * `TWGameManager.checkEMPMines` (:8532-8581): there is no roll to go off. A
 * unit on the ground of more than the setting less 10 tons sets it off, the
 * pulse reaches every unit in the hex, and the field is used up. The caller
 * has already left out a unit in the air.
 */
export function setOffEmp(
  host: IMineHost,
  trigger: IUnitGameState,
  hex: IHexCoordinate,
  minefield: IRepresentedMinefieldState,
): boolean {
  if ((host.tonnageOf(trigger.id) ?? 0) <= (minefield.setting ?? 0) - 10)
    return false;

  const others = Object.values(host.state().units).filter(
    (unit) =>
      unit.id !== trigger.id &&
      hexEquals(unit.position, hex) &&
      getUnitLifecycle(unit).standing.kind === 'onField',
  );
  for (const { id, unitType } of [trigger, ...others]) {
    applyEmpPulse(host, id, hex, isBattleMechLikeUnitType(unitType));
  }
  const used = minefieldAfterDetonation({
    unitId: trigger.id,
    coord: hex,
    minefield,
    d6Roller: host.d6Roller,
  });
  if (used) host.changeMinefield(used);
  return true;
}

/**
 * What the pulse does to one unit (EMPMineEffectResolver.java:157-233): a
 * platoon takes a die of damage, any other unit rolls on the table of its type.
 */
function applyEmpPulse(
  host: IMineHost,
  unitId: string,
  hex: IHexCoordinate,
  isBattleMech: boolean,
): void {
  const unit = entryAt(host.state().units, unitId);
  if (unit.destroyed) return;
  if ((host.tonnageOf(unitId) ?? 0) > EMP_IMMUNE_ABOVE_TONS) return;
  if (unit.combatState?.kind === 'aero' && unit.isAirborne) return;
  if (unit.combatState?.kind === 'platoon') {
    host.strikeUnit(unitId, host.d6Roller(), hex);
    return;
  }
  const roll = roll2d6(host.d6Roller).total;
  const modifier = unit.hasDroneOS ? 2 : 0;
  const modifiedRoll = roll + modifier;
  const [noEffectMax, interferenceMax] = empThresholds(unit, isBattleMech);
  const effect =
    modifiedRoll <= noEffectMax
      ? 'none'
      : modifiedRoll <= interferenceMax
        ? 'interference'
        : 'shutdown';
  const durationTurns = effect === 'none' ? undefined : host.d6Roller();
  host.emp({
    unitId,
    hex,
    roll,
    modifier,
    modifiedRoll,
    effect,
    ...(durationTurns !== undefined ? { durationTurns } : {}),
    source: 'minefield',
  });
}

/**
 * The highest rolls of "no effect" and of "interference"; anything above shuts
 * the unit down (EMPMineEffectsTable.java:53-61,69-109).
 */
function empThresholds(
  unit: IUnitGameState,
  isBattleMech: boolean,
): readonly [number, number] {
  switch (unit.combatState?.kind) {
    case 'proto':
      return [5, 8];
    case 'squad':
      return [5, 7];
    case 'vehicle':
      return unit.unitType === UnitType.SUPPORT_VEHICLE ? [4, 6] : [5, 7];
    case 'aero':
      return unit.unitType === UnitType.CONVENTIONAL_FIGHTER ? [5, 7] : [6, 8];
    default:
      return isBattleMech && unit.unitType !== UnitType.INDUSTRIALMECH
        ? [6, 8]
        : [5, 7];
  }
}
