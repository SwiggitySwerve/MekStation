/**
 * The eye and the key light share the same posed triangles. The orthographic
 * projections have a right-handed basis, so positive signed areas face us.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IRoundedSurface } from './roundedSurface';

import { normalize, type V3 } from '../mechMeshGround';
import { TABLETOP_LIGHT as SUN } from '../sceneryPalette';

const across = normalize([SUN[2], 0, -SUN[0]]);
const down: V3 = [
  SUN[1] * across[2],
  SUN[2] * across[0] - SUN[0] * across[2],
  -SUN[1] * across[0],
];

export interface IDepthBuffer {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly density: number;
  readonly depth: Float32Array;
}

export interface IEyeBuffer extends IDepthBuffer {
  readonly surface: Uint32Array;
  readonly normals: Float32Array;
}

// Incremental edge equations cover both sides of seams. Depth, then the
// interpolated normal of the winning triangle, decide the visible sample.
function triangle(
  b: IDepthBuffer,
  eye: IEyeBuffer | undefined,
  points: Float32Array,
  normals: Float32Array,
  ia: number,
  ip: number,
  iq: number,
  surface: number,
) {
  const ax = points[ia],
    ay = points[ia + 1],
    az = points[ia + 2];
  const px = points[ip],
    py = points[ip + 1],
    qx = points[iq],
    qy = points[iq + 1];
  const dx1 = px - ax,
    dy1 = py - ay,
    dx2 = qx - ax,
    dy2 = qy - ay;
  const area = dx1 * dy2 - dy1 * dx2;
  if (area < 1e-8) return;
  const x0 = Math.ceil(Math.min(ax, px, qx)),
    x1 = Math.floor(Math.max(ax, px, qx));
  const y0 = Math.ceil(Math.min(ay, py, qy)),
    y1 = Math.floor(Math.max(ay, py, qy));
  if (x0 > x1 || y0 > y1) return;
  const du = dy2 / area,
    dv = -dy1 / area;
  for (let y = y0; y <= y1; y++) {
    let u = (x0 - ax) * du - ((y - ay) * dx2) / area;
    let v = (x0 - ax) * dv + ((y - ay) * dx1) / area;
    let i = y * b.width + x0;
    for (let x = x0; x <= x1; x++, i++, u += du, v += dv) {
      if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue;
      const z = az + u * (points[ip + 2] - az) + v * (points[iq + 2] - az);
      if (z <= b.depth[i]) continue;
      b.depth[i] = z;
      if (!eye) continue;
      eye.surface[i] = surface;
      const w = 1 - u - v;
      const nx = w * normals[ia] + u * normals[ip] + v * normals[iq];
      const ny =
        w * normals[ia + 1] + u * normals[ip + 1] + v * normals[iq + 1];
      const nz =
        w * normals[ia + 2] + u * normals[ip + 2] + v * normals[iq + 2];
      const scale = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      eye.normals[3 * i] = nx * scale;
      eye.normals[3 * i + 1] = ny * scale;
      eye.normals[3 * i + 2] = nz * scale;
    }
  }
}

export function rasterize(
  surfaces: readonly IRoundedSurface[],
  density: number,
  camera: V3,
): IEyeBuffer;
export function rasterize(
  surfaces: readonly IRoundedSurface[],
  density: number,
): IDepthBuffer;
export function rasterize(
  surfaces: readonly IRoundedSurface[],
  density: number,
  camera?: V3,
): IDepthBuffer {
  const direction = camera ?? SUN;
  const right = camera ? [1, 0, 0] : across;
  const vertical = camera ? [0, camera[2], -camera[1]] : down;
  let left = Infinity,
    top = Infinity,
    end = -Infinity,
    bottom = -Infinity;
  const projected = surfaces.map(({ positions: p }) => {
    const out = new Float32Array(p.length);
    for (let k = 0; k < p.length; k += 3) {
      const x = p[k],
        y = p[k + 1],
        z = p[k + 2];
      const a = (right[0] * x + right[2] * z) * density;
      const b = (vertical[0] * x + vertical[1] * y + vertical[2] * z) * density;
      left = Math.min(left, a);
      top = Math.min(top, b);
      end = Math.max(end, a);
      bottom = Math.max(bottom, b);
      out[k] = a;
      out[k + 1] = b;
      out[k + 2] = direction[0] * x + direction[1] * y + direction[2] * z;
    }
    return out;
  });
  if (!surfaces.length) left = top = end = bottom = 0;
  const x = Math.floor(left) - 2,
    y = Math.floor(top) - 2;
  const width = Math.ceil(end) + 2 - x,
    height = Math.ceil(bottom) + 2 - y;
  const size = width * height;
  const b: IDepthBuffer = {
    x: x / density,
    y: y / density,
    width,
    height,
    density,
    depth: new Float32Array(size).fill(-Infinity),
  };
  const eye = camera
    ? {
        ...b,
        surface: new Uint32Array(size),
        normals: new Float32Array(3 * size),
      }
    : undefined;
  for (let s = 0; s < surfaces.length; s++) {
    const p = projected[s],
      { indices, normals } = surfaces[s];
    for (let k = 0; k < p.length; k += 3) {
      p[k] -= x + 0.5;
      p[k + 1] -= y + 0.5;
    }
    for (let k = 0; k < indices.length; k += 3) {
      triangle(
        b,
        eye,
        p,
        normals,
        3 * indices[k],
        3 * indices[k + 1],
        3 * indices[k + 2],
        s,
      );
    }
  }
  return eye ?? b;
}

/** Four filtered samples soften the projected penumbra without blurring seams. */
export function shadowAt(
  b: IDepthBuffer,
  x: number,
  y: number,
  z: number,
  bias: number,
): number {
  const u = (x * across[0] + z * across[2] - b.x) * b.density - 0.5;
  const v = (x * down[0] + y * down[1] + z * down[2] - b.y) * b.density - 0.5;
  const col = Math.floor(u),
    row = Math.floor(v);
  if (col < 0 || row < 0 || col >= b.width - 1 || row >= b.height - 1) return 0;
  const i = row * b.width + col,
    t = x * SUN[0] + y * SUN[1] + z * SUN[2] + bias;
  const a = u - col,
    c = v - row;
  const d = b.depth;
  return (
    (1 - c) * ((d[i] > t ? 1 - a : 0) + (d[i + 1] > t ? a : 0)) +
    c * ((d[i + b.width] > t ? 1 - a : 0) + (d[i + b.width + 1] > t ? a : 0))
  );
}
