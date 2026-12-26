/**
 * Shaded, transparent view of the actual posed solids. No document, asset
 * requests, time, randomness or WebGL context is needed for this pass.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IMechMaterialPalette } from '../mechMesh';

import { MechPartMaterial as M } from '../mechKitParts';
import { normalize, type IGroundModel, type V3 } from '../mechMeshGround';
import { TABLETOP_LIGHT as SUN } from '../sceneryPalette';
import { tabletopChannels } from '../tabletopColor';
import {
  rasterize,
  shadowAt,
  type IDepthBuffer,
  type IEyeBuffer,
} from './depthBuffer';
import { roundedSurfaces } from './roundedSurface';

export interface IPaintedMiniature {
  readonly rgba: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;
  readonly density: number;
}

const rim = normalize([0.94, -0.52, 0.42]);
const positive = (x: number) => Math.max(0, x);

/** Compare depth in a short radius around the contact, suppressing surfaces
 * behind the tangent plane and distant foreground objects. */
function cover(
  depth: Float32Array,
  z: number,
  nz: number,
  radius: number,
  j: number,
  plane: number,
) {
  const gap = depth[j] - z;
  if (gap < -5 || gap > 5) return 0;
  const projection = gap * nz + plane * radius;
  return projection > 0.035
    ? Math.min(1, projection / Math.sqrt(radius * radius + gap * gap)) *
        (1 - (gap * gap) / 25)
    : 0;
}

function occlusion(
  eye: IEyeBuffer,
  i: number,
  x: number,
  y: number,
  nx: number,
  ny: number,
  nz: number,
  r: number,
) {
  const { width: w, height, depth, density } = eye;
  const radius = r / density;
  const z = depth[i];
  return (
    (x >= r ? cover(depth, z, nz, radius, i - r, -nx) : 0) +
    (x + r < w ? cover(depth, z, nz, radius, i + r, nx) : 0) +
    (y >= r ? cover(depth, z, nz, radius, i - w * r, -ny) : 0) +
    (y + r < height ? cover(depth, z, nz, radius, i + w * r, ny) : 0)
  );
}

function finish(color: string, material: M) {
  const base = tabletopChannels(color);
  return {
    base,
    material,
    warm: base[0] > base[2],
    metal: material === M.Weapon || material === M.Frame,
  };
}
type Finish = ReturnType<typeof finish>;

// Roll the brightest highlights into the available range without clipping
// the reflected shape in ivory, glass or polished edges.
const rolloff = (x: number) => (x < 208 ? x : 255 - 2209 / (x - 161));

/** Depth slack in shadow map cells. The four samples of `shadowAt` lie up to
 * one cell away in both directions, where a flat face can be the square root
 * of two times its slope against the light nearer to it. With less slack the
 * face draws stripes of its own shadow. The normal is averaged at corners and
 * can face the light a little more than the face does, hence the .1. */
function shadowBias(direct: number) {
  const facing = Math.max(0.08, direct - 0.1);
  return 0.1 + Math.SQRT2 * (Math.sqrt(1 - facing * facing) / facing);
}

function illuminate(
  eye: IEyeBuffer,
  shadow: IDepthBuffer,
  paints: readonly Finish[],
  camera: V3,
) {
  const { density, width, height, depth, surface, normals } = eye;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const half = normalize([SUN[0], SUN[1] + camera[1], SUN[2] + camera[2]]);
  const near = Math.max(1, Math.round(density * 0.6)),
    far = Math.max(2, Math.round(density * 2.1));
  for (let row = 0; row < height; row++) {
    const sy = eye.y + (row + 0.5) / density;
    for (let col = 0; col < width; col++) {
      const i = row * width + col,
        t = depth[i];
      if (t === -Infinity) continue;
      const { base, material, metal, warm } = paints[surface[i]];
      const nx = normals[3 * i],
        ny = normals[3 * i + 1],
        nz = normals[3 * i + 2];
      const vy = ny * camera[2] - nz * camera[1],
        toward = positive(ny * camera[1] + nz * camera[2]);
      const x = eye.x + (col + 0.5) / density;
      const y = sy * camera[2] + t * camera[1];
      const z = t * camera[2] - sy * camera[1];
      const j = i * 4;
      pixels[j + 3] = 255;
      const direct = positive(nx * SUN[0] + ny * SUN[1] + nz * SUN[2]);
      const bias = shadowBias(direct) / shadow.density;
      const key = direct > 0 ? 1 - shadowAt(shadow, x, y, z, bias) : 0;
      const contact = occlusion(eye, i, col, row, nx, vy, toward, near);
      const overlap = occlusion(eye, i, col, row, nx, vy, toward, far);
      const ao = Math.max(0.26, 1 - 0.24 * contact - 0.16 * overlap);
      const h = positive(nx * half[0] + ny * half[1] + nz * half[2]);
      if (material === M.Eye || material === M.Glint) {
        const glint = material === M.Glint ? 1 : 0;
        const lit =
          glint || (0.78 + 0.24 * vy + 0.16 * direct) * (0.73 + 0.27 * ao);
        const reflection = Math.max(...base) > 64 ? 165 * h ** 26 * key : 0;
        pixels[j] = base[0] * lit + reflection;
        pixels[j + 1] = base[1] * lit + reflection;
        pixels[j + 2] = base[2] * lit + reflection;
        continue;
      }
      const bounce = positive(nx * rim[0] + ny * rim[1] + nz * rim[2]);
      const edge = bounce * (1 - toward) ** 2;
      const sky = Math.min(1.04, 0.79 + 0.005 * positive(z) + 0.003 * y);
      const ambient = 0.38 + 0.135 * nz + 0.13 * bounce;
      const sun = direct * (0.065 + 0.84 * key);
      const value = sky * (ambient * ao + sun * (0.6 + 0.4 * ao));
      const sheen = metal ? 0.78 * h ** 42 : 0.45 * h ** 28;
      const reflected = 2 * toward * nz - camera[2];
      const environment = metal
        ? 0.095 * positive(reflected + 0.6) + 0.08 * positive(-reflected - 0.25)
        : 0;
      const gloss = (sheen * key + environment + 0.32 * edge) * ao;
      const cool = (1 - direct * key) * ao;
      const r = base[0] * value + gloss * (warm ? 251 : 198) + cool * 4;
      const g = base[1] * value + gloss * 230 + cool * 9;
      const b = base[2] * value + gloss * (warm ? 207 : 254) + cool * 17;
      // Preserve the pigment's hue through the highlight shoulder.
      const peak = Math.max(r, g, b);
      const scale = peak > 208 ? rolloff(peak) / peak : 1;
      pixels[j] = r * scale;
      pixels[j + 1] = g * scale;
      pixels[j + 2] = b * scale;
    }
  }
  return pixels;
}

export function paintMiniature(
  model: IGroundModel,
  palette: IMechMaterialPalette,
  density: number,
): IPaintedMiniature {
  const surfaces = roundedSurfaces(model, density >= 4);
  const shadow = rasterize(surfaces, Math.min(12, Math.max(5, density)));
  const eye = rasterize(surfaces, density, model.camera);
  const paints = surfaces.map(({ part }) =>
    finish(palette[part.material], part.material),
  );
  return {
    x: eye.x,
    y: eye.y,
    width: eye.width,
    height: eye.height,
    density,
    rgba: illuminate(eye, shadow, paints, model.camera),
  };
}
