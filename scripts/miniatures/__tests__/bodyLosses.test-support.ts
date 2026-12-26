/** Section losses of a sculpted body, checked on its real STL. */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import {
  defaultBipedSectionCuts,
  segmentBodySurfaces,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { ChassisSource } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { shellsOf } from '@/components/gameplay/miniatureHierarchy/meshShells';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { attachedGroups } from '../bodies/attach';
import { check } from '../bodies/measure';
import { fromIndexed, weldKey } from '../bodies/mesh';
import { partFinishes } from '../bodies/sculpted';
import { prepareSculpture, TRIANGLE_TARGETS } from '../convert';
import { encodeMiniature } from '../encode';
import { finalizeLimbCuts } from '../gallery/finalizeLimbCuts';
import { describeBody, type IBodyUnderTest } from './bodyFiles.test-support';

export interface IBodyLosses {
  readonly chassisId: string;
  readonly waist: number;
  readonly panes: readonly string[];
  /** Each simplified fitting must still enclose space with its faces out. */
  readonly solidFittings?: boolean;
  /** Sections that the mech does not have. */
  readonly missing?: readonly SectionId[];
  /** The parts that leave with each section. */
  readonly losses: readonly (readonly [SectionId, RegExp])[];
}

/** Triangle corners of every part that is in `surfaces`. */
function counts(
  surfaces: readonly IMiniatureSurface[],
  owners: ReadonlyMap<string, string>,
) {
  const counts = new Map<string, number>();
  for (const { positions: p, indices } of surfaces)
    for (const i of indices) {
      const name = owners.get(p.subarray(3 * i, 3 * i + 3).join());
      if (!name) throw Error('Unexpected new corner ' + i);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  return counts;
}

/** The body as the gallery converts it, and the part at each of its corners. */
async function converted(
  { body, parts, raw }: IBodyUnderTest,
  waist: number,
  target: number,
) {
  const at = new Map<string, string>();
  for (const { name, mesh } of parts)
    for (const v of mesh.flat()) at.set(weldKey(v), name);
  const owners = new Map<string, string>();
  // Aerial tips may lose a vertex. Measure the height of the surviving
  // print to identify the corners after the final uniform rescaling.
  const surfaces = await prepareSculpture(
    raw,
    {
      forward: '+y',
      waist,
      paint: [],
      keepFaces: body.keepFaces,
      boardParts: body.boardParts,
      vertexFinishes: (source, remap) => {
        const points = Array.from(remap, (dest, i) =>
          dest < remap.length
            ? source.positions.subarray(i * 3, i * 3 + 3)
            : undefined,
        ).filter((p) => p !== undefined);
        const zs = points.map((p) => p[2]);
        const floor = Math.min(...zs);
        const scale = 100 / (Math.max(...zs) - floor);
        for (const p of points) {
          const name = at.get(p.join())!;
          const location = p.map((v, j) => (v - (j === 2 ? floor : 0)) * scale);
          owners.set(location.join(), name);
        }
        return partFinishes(body, source, remap);
      },
      useSourceOrigin: true,
      pivot: [0, 0],
      height: 100,
    },
    target,
  );
  return { surfaces, owners };
}

/** At both sizes the panes stay whole, and every section leaves in whole
 * parts: nothing of it stays, nothing else goes, and what stays is one piece. */
export function describeBodyLosses(
  name: string,
  { chassisId, waist, panes, solidFittings, missing = [], losses }: IBodyLosses,
): void {
  describeBody(name, (loaded) => {
    const { parts } = loaded;
    it.each(Object.values(TRIANGLE_TARGETS))(
      'keeps complete panes and removes whole named parts at target %i',
      async (target) => {
        const { surfaces, owners } = await converted(loaded, waist, target);
        if (
          target === TRIANGLE_TARGETS.studio &&
          loaded.body.keepFaces.size &&
          loaded.raw.indices.length > target * 3
        ) {
          const ordinary = await converted(
            { ...loaded, body: { ...loaded.body, keepFaces: new Set() } },
            waist,
            target,
          );
          const identity = {
            id: chassisId,
            level: 'studio' as const,
            sourceHash: loaded.body.sha256,
            credit: name,
          };
          expect(
            encodeMiniature(surfaces, identity).equals(
              encodeMiniature(ordinary.surfaces, identity),
            ),
          ).toBe(true);
        }
        // Simplification can open a gap where the source solids intersect.
        const groups = attachedGroups(surfaces.flatMap(fromIndexed));
        expect(groups.map((g) => g.length)).toHaveLength(1);
        if (solidFittings) {
          const flatOrInverted = groups[0].filter(({ mesh }) => {
            const { volume, open } = check(mesh);
            return open !== 0 || volume <= 1e-9;
          });
          expect(flatOrInverted).toHaveLength(0);
        }
        const eyes = surfaces.filter((s) => s.material === M.Eye);
        expect(new Set(shellsOf(eyes).shells.flat()).size).toBe(panes.length);
        const before = counts(surfaces, owners);
        expect([...counts(eyes, owners).keys()].sort()).toEqual(panes);
        expect(
          parts.map((p) => p.name).filter((name) => !before.has(name)),
        ).toEqual([]);
        const sectionCuts = defaultBipedSectionCuts(surfaces).filter(
          (c) => !missing.includes(c.section),
        );
        const { table } = finalizeLimbCuts(
          {
            version: 1,
            source: ChassisSource.GALLERY_CANDIDATE,
            configuration: MechConfiguration.BIPED,
            chassisId,
            sections: sectionCuts.map((c) => c.section),
            joints: [],
            hardpoints: [],
            sectionCuts,
          },
          surfaces,
          [],
          [],
          () => [],
        );
        for (const [section, pattern] of losses) {
          const result = segmentBodySurfaces(
            surfaces,
            [section],
            table.sectionCuts,
          );
          expect(result.capTriangles).toBe(0);
          const after = counts(result.surfaces, owners);
          const wrong = parts
            .filter(
              ({ name }) =>
                (after.get(name) ?? 0) !==
                (pattern.test(name) ? 0 : (before.get(name) ?? 0)),
            )
            .map((p) => p.name);
          expect({ section, wrong }).toEqual({ section, wrong: [] });
          // The original solids are checked below. Check the simplified
          // pieces too, since a lost contact can leave a fitting in mid-air.
          if (loaded.raw.indices.length > 3 * target) {
            const remaining = attachedGroups(
              result.surfaces.flatMap(fromIndexed),
            );
            expect({ section, groups: remaining.length }).toEqual({
              section,
              groups: 1,
            });
          }
        }
      },
      30000,
    );

    it('leaves no part floating when a section is gone', () => {
      const loose = losses.filter(([, pattern]) => {
        const rest = parts.filter((p) => !pattern.test(p.name));
        return attachedGroups(rest.flatMap((p) => p.mesh)).length !== 1;
      });
      expect(loose.map(([section]) => section)).toEqual([]);
    }, 30000);
  });
}
