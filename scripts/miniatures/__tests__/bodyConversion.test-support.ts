/** @spec docs/miniature-weapon-mounts.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import type { IBodyUnderTest } from './bodyFiles.test-support';

import { weldKey } from '../bodies/mesh';
import { partFinishes } from '../bodies/sculpted';
import { prepareSculpture, type IModelTreatment } from '../convert';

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
        const points = Array.from(remap, (dest, i) =>
          dest < remap.length
            ? source.positions.subarray(i * 3, i * 3 + 3)
            : undefined,
        ).filter((p) => p !== undefined);
        const zs = points.map((p) => p[2]);
        const floor = Math.min(...zs);
        const scale = 100 / (Math.max(...zs) - floor);
        if (profile) {
          const radius = points.reduce(
            (r, p) =>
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
        for (const p of points) {
          const name = at.get(p.join())!;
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
