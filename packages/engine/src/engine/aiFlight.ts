import type { IGameSession, IHexGrid } from '@/types/gameplay';

import { chooseFlight } from '@/utils/gameplay/aerospace/flightPilot';
import { type IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';
import {
  aircraftSitsOut,
  isInFlight,
} from '@/utils/gameplay/aerospace/flightStatus';
import { chooseTakeOff } from '@/utils/gameplay/aerospace/takeOff';
import { viewerKnownSessionUnits } from '@/utils/gameplay/viewerVisibility';

import { chooseAIBombs } from './aiBombing';
import { sparedBy } from './aiHonor';

/**
 * The orders the computer gives an aircraft, with the enemies its side sees.
 * One on the ground takes off, or gets none and moves there.
 */
export function chooseAIFlight(
  session: IGameSession,
  unitId: string,
  grid: IHexGrid,
): IAircraftOrders | undefined {
  const { phase, units } = session.currentState;
  const unit = units[unitId];
  if (!unit || aircraftSitsOut(unit, phase)) return undefined;
  if (!isInFlight(unit))
    return chooseTakeOff(session, unit, grid, chooseAIBombs(session, unit));
  const spared = sparedBy(session, unit.side);
  const enemies = Object.values(
    viewerKnownSessionUnits(session, grid, unit.side),
  ).filter(({ id, side }) => side !== unit.side && !spared.has(id));
  return chooseFlight(unit, enemies, grid, chooseAIBombs(session, unit));
}
