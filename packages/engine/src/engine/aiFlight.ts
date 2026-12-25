import type { IGameSession, IHexGrid } from '@/types/gameplay';

import { chooseFlight } from '@/utils/gameplay/aerospace/flightPilot';
import {
  aircraftSitsOut,
  isInFlight,
  type IAircraftOrders,
} from '@/utils/gameplay/aerospace/flightState';
import { viewerKnownSessionUnits } from '@/utils/gameplay/viewerVisibility';

import { chooseAIBombs } from './aiBombing';

/** The orders the computer gives an aircraft, with the enemies its side sees. */
export function chooseAIFlight(
  session: IGameSession,
  unitId: string,
  grid: IHexGrid,
): IAircraftOrders | undefined {
  const { phase, units } = session.currentState;
  const unit = units[unitId];
  if (!unit || !isInFlight(unit) || aircraftSitsOut(unit, phase))
    return undefined;
  const enemies = Object.values(
    viewerKnownSessionUnits(session, grid, unit.side),
  ).filter(({ side }) => side !== unit.side);
  return chooseFlight(unit, enemies, grid, chooseAIBombs(session, unit));
}
