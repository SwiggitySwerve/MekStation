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

import { TerrainType } from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { appendUnitDestroyedEvent } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionEvents';
import { iceFall } from './gameSessionPhysicalFalls';
import { hexEquals } from './hexMath';
import { fallWaterDepth } from './movement/fallDrop';
import { isDrivingQuadVee } from './movement/quadVee';
import { effectiveSessionGrid, terrainFeaturesAt } from './sessionTerrain';
import { unitFallEvents } from './unitFall';

/** Ways of moving that carry a unit over or through open water. */
const STAYS_UP =
  /^(hover|wige|hydrofoil|naval|submarine|umu|scuba|biped[ _]swim|quad[ _]swim)$/i;

/** Whether the water takes the unit once the ice under it is gone. */
function fallsIn(unit: IUnitGameState): boolean {
  const combat = unit.combatState;
  const altitude =
    combat?.kind === 'vehicle' || combat?.kind === 'aero'
      ? (combat.state.altitude ?? 0)
      : 0;
  return (
    !unit.destroyed &&
    !unit.hasRetreated &&
    !unit.hasEjected &&
    unit.isAirborne !== true &&
    altitude === 0 &&
    // A squad on another unit goes down with it.
    (combat?.kind !== 'squad' && combat?.kind !== 'platoon'
      ? true
      : combat.state.swarmingUnitId === undefined) &&
    !STAYS_UP.test(unit.motionType ?? '') &&
    !isDrivingQuadVee(unit)
  );
}

/** Drop what stood on the ice of `hex`, now that the ice is gone. */
export function dropThroughIce<Log extends ICombatLog>(
  log: Log,
  hex: IHexCoordinate,
  { d6Roller, grid }: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): Log {
  const board = effectiveSessionGrid(log, grid);
  const depth = board ? fallWaterDepth(board, hex) : 0;
  const bridged = terrainFeaturesAt(board, hex).some(
    ({ type }) => type === TerrainType.Bridge,
  );
  if (!board || depth === 0 || bridged) return log;
  let next = log;
  for (const { id, position } of Object.values(log.currentState.units)) {
    const unit = next.currentState.units[id];
    if (!unit || !hexEquals(position, hex) || !fallsIn(unit)) continue;
    // A ProtoMech is too light for the fall to hurt it.
    if (unit.combatState?.kind === 'proto') continue;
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
    const piloting =
      next.units?.find((each) => each.id === id)?.piloting ??
      unit.piloting ??
      5;
    next = unitFallEvents(next, {
      ...iceFall(
        {
          unit,
          piloting,
          optionalRules: next.config.optionalRules,
          d6Roller,
        },
        depth,
      ),
      grid: board,
    }).reduce(appendEvent, next);
  }
  return next;
}
