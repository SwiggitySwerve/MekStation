/**
 * What stands on ice over water when that ice is gone falls in: a 'Mech to the
 * bottom, anything else that cannot float or swim is lost (`resolveIceBroken`,
 * TWGameManager.java:31469-31493, and `doEntityFall`, :24895-24907, MegaMek
 * 48fcb2f64a1b).
 */
import type {
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { DEFAULT_PILOTING } from '@/constants/PilotConstants';
import { TerrainType } from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { skillsInBattle } from './crewSeats';
import { appendUnitDestroyedEvent } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionEvents';
import { iceFall } from './gameSessionPhysicalFalls';
import { hexEquals } from './hexMath';
import { fallWaterDepth } from './movement/fallDrop';
import { isDrivingQuadVee } from './movement/quadVee';
import { effectiveSessionGrid, terrainFeaturesAt } from './sessionTerrain';
import { unitFallEvents } from './unitFall';
import { getUnitOperability } from './unitOperability';

/** Ways of moving that carry a unit over or through open water. */
const STAYS_UP =
  /^(hover|wige|hydrofoil|naval|submarine|umu|scuba|biped[ _]swim|quad[ _]swim)$/i;

/** Whether the unit stays on top of open water, or lives in it. */
export function staysUpInWater(unit: IUnitGameState): boolean {
  return STAYS_UP.test(unit.motionType ?? '') || isDrivingQuadVee(unit);
}

/** Whether the water takes the unit once the ice under it is gone. */
function fallsIn(unit: IUnitGameState): boolean {
  const combat = unit.combatState;
  const altitude =
    combat?.kind === 'vehicle' || combat?.kind === 'aero'
      ? (combat.state.altitude ?? 0)
      : 0;
  return (
    getUnitOperability(unit).onField &&
    unit.isAirborne !== true &&
    altitude === 0 &&
    // A squad on another unit goes down with it.
    (combat?.kind !== 'squad' && combat?.kind !== 'platoon'
      ? true
      : combat.state.swarmingUnitId === undefined) &&
    !staysUpInWater(unit)
  );
}

/** Whether open water takes the unit down and harms it. */
export function sinksUnder(unit: IUnitGameState): boolean {
  // A ProtoMech is too light for the fall to hurt it.
  return fallsIn(unit) && unit.combatState?.kind !== 'proto';
}

/** Whether `unit`, on the surface of `hex`, goes under now that the ice is gone. */
export function sinksIn(
  unit: IUnitGameState,
  board: IHexGrid | undefined,
  hex: IHexCoordinate,
): boolean {
  return opensWater(board, hex) && sinksUnder(unit);
}

/** Whether a unit at ground level in `hex` has nothing but water below it. */
function opensWater(
  board: IHexGrid | undefined,
  hex: IHexCoordinate,
): board is IHexGrid {
  return (
    board !== undefined &&
    fallWaterDepth(board, hex) > 0 &&
    !terrainFeaturesAt(board, hex).some(
      ({ type }) => type === TerrainType.Bridge,
    )
  );
}

/** Drop what stood on the ice of `hex`, now that the ice is gone. */
export function dropThroughIce<Log extends ICombatLog>(
  log: Log,
  hex: IHexCoordinate,
  { d6Roller, grid }: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): Log {
  const board = effectiveSessionGrid(log, grid);
  if (!opensWater(board, hex)) return log;
  let next = log;
  for (const { id, position } of Object.values(log.currentState.units)) {
    const unit = next.currentState.units[id];
    if (!unit || !hexEquals(position, hex) || !sinksIn(unit, board, hex))
      continue;
    if (unit.combatState) {
      const { phase, turn } = next.currentState;
      next = appendUnitDestroyedEvent(next, {
        turn,
        phase,
        unitId: id,
        cause: 'damage',
      });
      continue;
    }
    const { piloting = DEFAULT_PILOTING } = skillsInBattle(next, id);
    next = unitFallEvents(next, {
      ...iceFall(
        {
          unit,
          piloting,
          optionalRules: next.config.optionalRules,
          d6Roller,
        },
        fallWaterDepth(board, hex),
      ),
      grid: board,
    }).reduce(appendEvent, next);
  }
  return next;
}
