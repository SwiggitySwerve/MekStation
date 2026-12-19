import type { TabletopVertexProjector } from '../mechMeshGround';

/** The same view for pre-rendered thumbnails and the live workshop.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { rotateMapPoint } from '../../HexMapDisplay/projection';

const inclination = (22 * Math.PI) / 180;
export const studioCamera: TabletopVertexProjector = (x, y, z, steps) => {
  const p = rotateMapPoint({ x, y }, steps);
  return { x: p.x, y: p.y * Math.sin(inclination) - z * Math.cos(inclination) };
};
