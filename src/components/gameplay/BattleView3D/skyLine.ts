/** Where the sky of the 3D view begins: at the end of the drawn land ahead. */
import * as THREE from 'three';

import { LAND_REACH } from '../HexMapDisplay/HexMapDisplay.boardSurroundLand';

/** The two of the twelve directions beside an angle, and the way between them. */
function beside(angle: number): [from: number, to: number, part: number] {
  const at = angle / (Math.PI / 6) + 24;
  const from = Math.floor(at);
  return [from % 12, (from + 1) % 12, at - from];
}

/** How far the board reaches from its middle toward this angle: a corner lies
 * on the sides of both directions beside it. */
function supportAt(supports: readonly number[], angle: number): number {
  const [from, to, part] = beside(angle);
  const step = Math.PI / 6;
  return (
    (supports[from] * Math.sin((1 - part) * step) +
      supports[to] * Math.sin(part * step)) /
    Math.sin(step)
  );
}

const ahead = new THREE.Vector3();
const point = new THREE.Vector3();

/** Heights on the screen (-1 to 1) where the fade of the land into the sky
 * begins and ends, and the height of the ground there. */
export function skyLine(
  camera: THREE.Camera,
  supports: readonly number[],
  landEnds: readonly number[],
): { readonly from: number; readonly end: number; readonly floor: number } {
  camera.getWorldDirection(ahead);
  // Seen from straight above there is no sky: the line moves away.
  const steep = THREE.MathUtils.smoothstep(-ahead.y, 0.87, 0.95);
  const length = Math.hypot(ahead.x, ahead.z);
  const x = ahead.x / length;
  const z = ahead.z / length;
  const angle = Math.atan2(z, x);
  const [left, right, part] = beside(angle);
  const floor = THREE.MathUtils.lerp(landEnds[left], landEnds[right], part);
  const edge = supportAt(supports, angle);
  const row = (distance: number): number =>
    point.set(x * distance, floor, z * distance).project(camera).y;
  return {
    from: row(edge + 2),
    end: row(edge + LAND_REACH * (0.95 + 12 * steep)),
    floor,
  };
}
