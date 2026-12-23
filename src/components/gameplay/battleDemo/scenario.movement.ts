/**
 * Check scripted paths against the same occupancy rules as live movement.
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 */
import {
  MovementType,
  type MovementAnimationMode,
  type IHexCoordinate,
} from '@/types/gameplay';
import { hexDistance, hexEquals } from '@/utils/gameplay/hexMath';
import { movementStackingDecision } from '@/utils/gameplay/movement/stacking';

import { fail } from './scenario.script';
import { stackingOccupant, type IDemoUnitState } from './scenario.units';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };

export function checkPath(
  units: readonly IDemoUnitState[],
  radius: number,
  actor: IDemoUnitState,
  mode: MovementAnimationMode,
  path: readonly IHexCoordinate[],
): void {
  const name = actor.profile.callsign;
  if (path.length < 2) fail(`${name} needs a path of two or more hexes`);
  if (!hexEquals(path[0], actor.position))
    fail(`${name} path must start where it stands`);
  if (mode === MovementType.Jump && !actor.profile.jumpJets)
    fail(`${name} has no jump jets`);
  const others = units.filter((u) => u !== actor && !u.destroyed);
  const mover = stackingOccupant(actor);
  path.forEach((hex, i) => {
    if (hexDistance(hex, ORIGIN) > radius - 1)
      fail(`${name} leaves the central board`);
    if (i > 0 && hexDistance(hex, path[i - 1]) !== 1)
      fail(`${name} skips a hex`);
    const last = i === path.length - 1;
    if (i === 0 || (mode === MovementType.Jump && !last)) return;
    const here = others.filter((o) => hexEquals(o.position, hex));
    if (here.length === 0) return;
    const access = movementStackingDecision(mover, here.map(stackingOccupant), {
      sequencedTurns: true,
    });
    if (last) {
      if (
        !(mode === MovementType.Jump ? access.canEndJump : access.canEndGround)
      )
        fail(`${name} would share a hex`);
    } else if (!access.canPassGround)
      fail(`${name} cannot pass through an enemy`);
  });
}
