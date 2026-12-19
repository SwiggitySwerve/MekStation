/**
 * Loft rounded mechanical profiles inside the fitted solids. The original
 * planes remain the seating planes. Turned fittings use their bore axis and
 * a full circle, broad armor has a continuous rolled edge and a flat land.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  MechPartMaterial as M,
  type IMechPart,
  type IPartMesh,
} from '../mechKitParts';
import { transformMeshVectors, type IGroundModel } from '../mechMeshGround';
import { machinedMeshes } from './machinedSurface';

export interface IRoundedSurface extends IPartMesh {
  readonly part: IMechPart;
}

const TURNED =
  /^(?:barrel|bore|muzzle|spar|tube|lens|prism|bridge|crystal|pulse|tile|facet|tip|tracer|stem|ember|port|nozzle)(?:-|$)/;
const BEARING =
  /^(?:elbow|ankle|joint|hinge|pivot|servo|knuckle|axle|hub|wheel|actuator|piston|bicep|thigh|waist|neck|shin)(?:-|$)/;
const SHELL =
  /^(?:torso|head|hump|pack|pad|dome|pauldron|shoulder|helmet|hip|forearm|knee|calf|carapace|hull|pelvis|crown|abdomen|breast|cheek|temple)(?:-|$)/;

/** Normalized cross section, fillet footprint and cap height for a solid. */
function profile(part: IMechPart) {
  const id = part.id.slice(part.id.lastIndexOf('/') + 1);
  const [w, d, h] = part.size;
  const turned =
    TURNED.test(id) && (part.id.startsWith('fit/') || d > Math.max(w, h));
  const bearing = BEARING.test(id);
  const shell = SHELL.test(id);
  const glass = part.material === M.Eye || part.material === M.Glint;
  const axis =
    turned || glass
      ? 1
      : bearing && w > d * 1.18 && w > h
        ? 0
        : shell || bearing
          ? 2
          : w < Math.min(d, h)
            ? 0
            : d < h
              ? 1
              : 2;
  const round = turned || glass || bearing;
  return {
    axis,
    corner: round ? 1 : shell ? 0.82 : 0.46,
    lip: turned ? 0.13 : glass ? 0.36 : bearing ? 0.24 : shell ? 0.48 : 0.29,
    cap: turned ? 0.13 : shell ? 0.62 : 0.38,
  };
}

type LocalMesh = IPartMesh;
const closeMeshes = new WeakMap<IMechPart, LocalMesh>();
const boardMeshes = new WeakMap<IMechPart, LocalMesh>();

function loft(part: IMechPart, close: boolean): LocalMesh {
  const cache = close ? closeMeshes : boardMeshes;
  const found = cache.get(part);
  if (found) return found;
  const { axis, corner, lip, cap } = profile(part);
  const a = (axis + 1) % 3,
    b = (axis + 2) % 3;
  const x = part.size[a] / 2,
    y = part.size[b] / 2,
    z = part.size[axis] / 2;
  const tiny = Math.max(x, y) < 0.98;
  const high = close && !tiny;
  const arc = high ? 6 : tiny ? 1 : 3;
  const steps = high ? 4 : 1;
  const length = 4 * (arc + 1);
  const rings = 2 * (steps + 1);
  const positions = new Float32Array(3 * length * rings),
    normals = new Float32Array(positions.length);
  const indices = new Uint32Array(((rings - 1) * length + length - 2) * 6);
  const rx = x * corner,
    ry = y * corner;
  const depth = Math.min(z * cap, Math.min(x, y) * lip * 1.45);
  const roll = Math.min(lip, depth / Math.min(x, y));
  const tx = Math.min(rx * 0.88, x * roll),
    ty = Math.min(ry * 0.88, y * roll);
  let k = 0;
  // Each quadrant includes its two tangency points. The span between
  // quadrants is a planar section, vanishing on a circular bearing.
  for (let row = 0; row < rings; row++) {
    const side = row <= steps ? -1 : 1;
    const phi =
      ((Math.PI / 2) * (side < 0 ? row - steps : row - steps - 1)) / steps;
    const u = Math.cos(phi),
      v = Math.sin(phi);
    for (let q = 0; q < 4; q++) {
      const cx = (q === 0 || q === 3 ? 1 : -1) * (x - rx);
      const cy = (q < 2 ? 1 : -1) * (y - ry);
      for (let j = 0; j <= arc; j++) {
        const theta = ((q + j / arc) * Math.PI) / 2;
        const c = Math.cos(theta),
          s = Math.sin(theta);
        positions[k + a] = cx + (rx - tx * (1 - u)) * c;
        positions[k + b] = cy + (ry - ty * (1 - u)) * s;
        positions[k + axis] = side * (z - depth) + v * depth;
        const nx = (u * c) / rx,
          ny = (u * s) / ry,
          nz = v / Math.min(rx, ry);
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        normals[k + a] = nx * inv;
        normals[k + b] = ny * inv;
        normals[k + axis] = nz * inv;
        k += 3;
      }
    }
  }
  // The ground transform reflects model Y. Reverse the local winding once.
  let n = 0;
  const triangle = (i: number, j: number, l: number) => {
    indices[n++] = i;
    indices[n++] = l;
    indices[n++] = j;
  };
  for (let r = 0; r < rings - 1; r++) {
    for (let j = 0; j < length; j++) {
      const p = r * length + j,
        t = r * length + ((j + 1) % length);
      triangle(p, t, t + length);
      triangle(p, t + length, p + length);
    }
  }
  const top = (rings - 1) * length;
  for (let i = 1; i < length - 1; i++) {
    triangle(0, i + 1, i);
    triangle(top, top + i, top + i + 1);
  }
  const result = { positions, normals, indices };
  cache.set(part, result);
  return result;
}

export function roundedSurfaces(
  model: IGroundModel,
  close: boolean,
): readonly IRoundedSurface[] {
  const machined = machinedMeshes(
    model.parts.map(({ part }) => part),
    close,
  );
  return model.parts.map(({ part, centre }) => {
    const local = part.skin ?? machined.get(part) ?? loft(part, close);
    const axes = model.axesOf(part);
    return {
      part,
      indices: local.indices,
      positions: transformMeshVectors(
        local.positions,
        axes,
        centre,
        part.skin ? part.size : undefined,
      ),
      normals: transformMeshVectors(local.normals, axes),
    };
  });
}
