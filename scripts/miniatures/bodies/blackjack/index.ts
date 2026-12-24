import type { Kit } from './kits';

/** MiniHulkMechs' Blackjack kit, rebuilt with independent weapons,
 * hip and shoulder bearings, cockpit frame and new armour. */
import { bounds } from '../measure';
import { mapVertices, partList, type Mesh, type IPart } from '../mesh';
import { closeGaps } from '../printCut';
import { cockpit, joints, legArmour, torsoArmour } from './armour';
import { arms, chest } from './guns';
import { faceFront, headCut, hips, shoulders } from './print';
export { BLACKJACK_KITS, type Kit } from './kits';

export function blackjack(
  kit: Kit,
  torso: Mesh,
  arm: Mesh,
  legs: Mesh,
): IPart[] {
  const { parts, part } = partList();
  const hip = hips(faceFront(legs));
  part('pelvis', hip.pelvis);
  part('right-leg', hip.right);
  part('left-leg', hip.left);
  legArmour(part);
  const shoulder = shoulders(faceFront(torso));
  joints(part, shoulder.ball, hip.right, shoulder.socket);
  const { body, head } = headCut(shoulder.torso);
  part('torso', chest(kit, body, part));
  part('head', head);
  torsoArmour(part);
  cockpit(head, part);
  arms(kit, faceFront(arm), shoulder.ball, part);
  const { lo, size } = bounds(parts.flatMap((p) => p.mesh));
  const scale = 100 / size[2];
  return parts.map(({ name, mesh }) => ({
    name,
    mesh: closeGaps(
      mapVertices(mesh, ([x, y, z]) => [
        x * scale,
        y * scale,
        (z - lo[2]) * scale,
      ]),
    ),
  }));
}
