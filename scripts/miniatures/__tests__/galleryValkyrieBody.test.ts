/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  defaultBipedSectionCuts,
  segmentBodySurfaces,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { ChassisSource } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { shellsOf } from '@/components/gameplay/miniatureHierarchy/meshShells';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { weldKey } from '../bodies/mesh';
import { encodeStl } from '../bodies/stlFile';
import { valkyrie } from '../bodies/valkyrie';
import { prepareSculpture, readStl } from '../convert';
import { finalizeLimbCuts } from '../gallery/finalizeLimbCuts';
import { modelTreatment, readRecipes } from '../recipes';

const parts = valkyrie();
const row = readRecipes().find((r) => r.default === 'valkyrie-original')!;
const raw = readStl(encodeStl(parts.flatMap((p) => p.mesh)).bytes);
const at = new Map<string, string>();
for (const { name, mesh } of parts)
  for (const v of mesh.flat()) at.set(weldKey(v), name);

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

const losses = [
  [S.HEAD, /^hd-/],
  [S.LEFT_UPPER_ARM, /^la-/],
  [S.RIGHT_UPPER_ARM, /^ra-/],
  [
    S.LEFT_FOREARM,
    /^la-(frame-elbow|cuff|ridge|frame-wrist|palm|knuckle|finger|thumb)/,
  ],
  [S.RIGHT_FOREARM, /^ra-(cuff|ridge|intake|frame-slot)/],
  [S.LEFT_HAND, /^la-(palm|knuckle|finger|thumb)/],
  [S.LEFT_SHIN, /^ll-(?!haunch|thigh|frame-hip)/],
  [S.RIGHT_SHIN, /^rl-(?!haunch|thigh|frame-hip)/],
  [S.LEFT_TORSO, /^l[ta]-/],
  [S.RIGHT_TORSO, /^r[ta]-/],
  [S.LEFT_THIGH, /^ll-/],
  [S.RIGHT_THIGH, /^rl-/],
  [S.LEFT_FOOT, /^ll-(toe|heel|vamp|instep)/],
  [S.RIGHT_FOOT, /^rl-(toe|heel|vamp|instep)/],
] as const;

it.each([8800, 42000])(
  'keeps complete panes and removes whole named parts at target %i',
  async (target) => {
    const profile = modelTreatment(row, 30, row.models[0]);
    const owners = new Map<string, string>();
    // Aerial tips may lose a vertex. Measure the height of the surviving
    // print to identify the corners after the final uniform rescaling.
    const surfaces = await prepareSculpture(
      raw,
      {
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
          for (const p of points) {
            const name = at.get(p.join())!;
            const location = p.map(
              (v, j) => (v - (j === 2 ? floor : 0)) * scale,
            );
            owners.set(location.join(), name);
          }
          return profile.vertexFinishes!(source, remap);
        },
        useSourceOrigin: true,
        pivot: [0, 0],
        height: 100,
        radius: undefined,
      },
      target,
    );
    const eyes = surfaces.filter((s) => s.material === M.Eye);
    expect(new Set(shellsOf(eyes).shells.flat()).size).toBe(3);
    const before = counts(surfaces, owners);
    expect([...counts(eyes, owners).keys()].sort()).toEqual([
      'hd-glass',
      'hd-glass-left',
      'hd-glass-right',
    ]);
    expect(before.size).toBe(parts.length);
    const sectionCuts = defaultBipedSectionCuts(surfaces).filter(
      (c) => c.section !== S.RIGHT_HAND,
    );
    const { table } = finalizeLimbCuts(
      {
        version: 1,
        source: ChassisSource.GALLERY_CANDIDATE,
        configuration: MechConfiguration.BIPED,
        chassisId: row.default!,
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
            (pattern.test(name) ? 0 : before.get(name)),
        )
        .map((p) => p.name);
      expect({ section, wrong }).toEqual({ section, wrong: [] });
    }
  },
  30000,
);
