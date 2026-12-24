/** The hexes a screen offers for an aircraft's bombs. */
import type {
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { isAirborneGameUnit } from '@/utils/gameplay/groundToGround';
import { hexEquals } from '@/utils/gameplay/hexMath';
import {
  buildViewerVisibility,
  isUnitHiddenFromViewer,
} from '@/utils/gameplay/viewerVisibility';

export interface IBombTarget {
  readonly hex: IHexCoordinate;
  /** The units on the ground there that the pilot sees, friends too. */
  readonly units: readonly IUnitGameState[];
}

/** Every hex flown over, those with the most foes over friends first. */
export function bombTargets(
  session: IGameSession,
  grid: IHexGrid,
  attacker: IUnitGameState,
): readonly IBombTarget[] {
  const path =
    attacker.combatState?.kind === 'aero'
      ? (attacker.combatState.state.flight?.path ?? [])
      : [];
  if (path.length === 0) return [];
  const viewer = buildViewerVisibility(session, grid, attacker.side);
  const seen = Object.values(session.currentState.units).filter(
    (unit) =>
      !unit.destroyed &&
      !unit.hasRetreated &&
      !unit.hasEjected &&
      !isAirborneGameUnit(unit) &&
      !isUnitHiddenFromViewer(viewer, unit.id),
  );
  const gain = ({ units }: IBombTarget) =>
    units.reduce((sum, { side }) => sum + (side === attacker.side ? -1 : 1), 0);
  return path
    .filter((hex, at) => path.findIndex((it) => hexEquals(it, hex)) === at)
    .map((hex) => ({
      hex,
      units: seen.filter(({ position }) => hexEquals(position, hex)),
    }))
    .sort((a, b) => gain(b) - gain(a));
}
