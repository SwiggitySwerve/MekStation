/** @spec docs/miniature-weapon-mounts.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import type { IRecipe } from '../recipes';
import type { IBodyUnderTest } from './bodyFiles.test-support';

import { weldKey } from '../bodies/mesh';
import { partFinishes } from '../bodies/sculpted';
import { prepareSculpture, upright, type IModelTreatment } from '../convert';

/** Use the same centering and pivot for solid checks and section removal.
 * The simplifier can choose different edges when the source moves. */
export const PROCEDURAL_BODIES = [
  {
    name: 'commando',
    original: 'Commando-COM-2D.stl',
    tons: 25,
    waist: 51,
    pivot: undefined,
  },
  {
    name: 'rifleman',
    original: 'Rifleman-RFL-3N.stl',
    tons: 60,
    waist: 61.85,
    pivot: [0, -2.3],
  },
  {
    name: 'spider',
    original: 'Spider-SDR-5V.stl',
    tons: 30,
    waist: 55.12,
    pivot: [0.78, -0.928],
  },
] as const;

/** A named body rotates about its source origin or an explicit offset from center. */
export function bodyRecipe(
  entry: IRecipe['models'][number],
  waist: number,
  pivot?: readonly [number, number],
): IRecipe {
  return {
    referenceId: entry.id,
    sourceId: entry.id,
    source: { title: '', author: '', listing: '', license: '' },
    treatment: {
      forward: '+y',
      waist,
      cockpit: [0, 0, 90, 5, 5],
      pivot: pivot && [...pivot],
      useSourceOrigin: !pivot,
    },
    models: [entry],
  };
}

/** The body as the gallery converts it, and the part at each of its corners. */
export async function converted(
  { body, parts, raw }: IBodyUnderTest,
  waist: number,
  target: number,
  profile?: IModelTreatment,
): Promise<{
  readonly surfaces: readonly IMiniatureSurface[];
  readonly owners: ReadonlyMap<string, string>;
  readonly height: number;
}> {
  const at = new Map<string, string>();
  for (const { name, mesh } of parts)
    for (const v of mesh.flat()) at.set(weldKey(v), name);
  const owners = new Map<string, string>();
  // Aerial tips may lose a vertex. Measure the height of the surviving
  // print to identify the corners after the final uniform rescaling.
  let height = 100;
  const surfaces = await prepareSculpture(
    raw,
    {
      forward: '+y',
      waist,
      paint: [],
      keepFaces: body.keepFaces,
      boardParts: body.boardParts,
      repairs: body.repairs,
      useSourceOrigin: true,
      pivot: [0, 0],
      height: 100,
      ...profile,
      vertexFinishes: (source, remap) => {
        // Names belong to the original corners, positions to the aligned print.
        const aligned = profile ? upright(source, profile) : source;
        const points = Array.from(remap, (dest, i) =>
          dest < remap.length
            ? {
                name: at.get(
                  source.positions.subarray(i * 3, i * 3 + 3).join(),
                )!,
                p: aligned.positions.subarray(i * 3, i * 3 + 3),
              }
            : undefined,
        ).filter((p) => p !== undefined);
        const zs = points.map(({ p }) => p[2]);
        const floor = Math.min(...zs);
        const scale = 100 / (Math.max(...zs) - floor);
        if (profile) {
          const radius = points.reduce(
            (r, { p }) =>
              Math.max(
                r,
                Math.hypot(
                  Math.fround(p[0] * scale),
                  Math.fround(p[1] * scale),
                ),
              ),
            0,
          );
          height = Math.min(
            profile.height,
            ((profile.radius ?? Infinity) * 100) / radius,
          );
        }
        for (const { name, p } of points) {
          const location = p.map((v, j) => (v - (j === 2 ? floor : 0)) * scale);
          owners.set(location.map((v) => v * (height / 100)).join(), name);
        }
        return profile
          ? profile.vertexFinishes!(source, remap)
          : partFinishes(body, source, remap);
      },
    },
    target,
  );
  return { surfaces, owners, height };
}
