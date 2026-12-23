/**
 * Losses on released prints that the game cuts with planes without box walls.
 * Two things once left a hull open: a point whose last digits differ between
 * neighboring faces, and a small loop that touches the outline of the hull.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { UNREPAIRED } from '@/components/gameplay/battleMiniatures/omittedParts';
import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  defaultBipedSectionCuts,
  segmentBodySurfaces,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  type ISectionCut,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';

import { LEVELS } from '../mounts/geometry';
import { gapLengths, newGaps } from './headLoss.test-support';
import { releasedModels } from './preparedBody.test-support';

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.setTimeout(120_000);

/** The game asks for the repair; the gallery tools do not. */
const asInGame = (
  body: readonly IMiniatureSurface[],
  lost: readonly S[],
  cuts: readonly ISectionCut[],
) => segmentBodySurfaces(body, lost, cuts, { repair: true });

/** The area of a mesh without its caps and other frame parts. */
function armor(mesh: readonly IMiniatureSurface[]): number {
  let area = 0;
  for (const { material, positions: p, indices } of mesh) {
    if (material === MechPartMaterial.Frame) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => 3 * indices[i + k]);
      const [u, v] = [b, c].map((q) =>
        [0, 1, 2].map((k) => p[q + k] - p[a + k]),
      );
      area +=
        Math.hypot(
          u[1] * v[2] - u[2] * v[1],
          u[2] * v[0] - u[0] * v[2],
          u[0] * v[1] - u[1] * v[0],
        ) / 2;
    }
  }
  return area;
}

const TORSOS = [S.LEFT_TORSO, S.RIGHT_TORSO] as const;

describeWithModels('side-torso loss on released prints', () => {
  it.each([
    'warhammer-primitive',
    'rifleman-primitive-50-t',
    'urbanmech-metro-3',
    'victor-vtr-10s',
  ])('closes the hull of %s with the default cuts', (id) => {
    const [print] = releasedModels(id);
    const faults: string[] = [];
    for (const level of LEVELS) {
      const body = print.mesh(level);
      const cuts = defaultBipedSectionCuts(body);
      for (const root of TORSOS) {
        const lost = sectionSubtree(root);
        const { surfaces } = asInGame(body, lost, cuts);
        const gaps = newGaps(body, surfaces, G.Upper).length;
        if (gaps) faults.push(`${level} ${root}: ${gaps}`);
      }
    }
    expect(faults).toEqual([]);
  });

  it('closes the Panther at x 4.5, where its outline has a mismatch', () => {
    // The shipped planes sit at 4.48 to avoid it. The cutter must not need that.
    const id = 'panther-alley-cat-1';
    const table = PREPARED_HARDPOINTS.table(id)!;
    const [print] = releasedModels(id);
    const faults: string[] = [];
    for (const level of LEVELS)
      for (const root of TORSOS) {
        const x = root === S.LEFT_TORSO ? -4.5 : 4.5;
        const cuts = table.sectionCuts!.map(
          (c): ISectionCut =>
            c.section === root
              ? { ...c, plane: { ...c.plane, point: [x, 0, 36] } }
              : c,
        );
        const body = print.mesh(level);
        const lost = sectionSubtree(root, table.configuration);
        const { surfaces } = asInGame(body, lost, cuts);
        const gaps = newGaps(body, surfaces, G.Upper).length;
        if (gaps) faults.push(`${level} ${root}: ${gaps}`);
      }
    expect(faults).toEqual([]);
  });

  it('closes the Catapult C1 at its exhaust, where a small loop meets the hull', () => {
    // Every outline point matches here. The cut is written out, because the
    // table of this body may use box walls, which never had the fault.
    const id = 'catapult-cplt-c1';
    const table = PREPARED_HARDPOINTS.table(id)!;
    const plain: ISectionCut = {
      section: S.RIGHT_TORSO,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [4.5, 0, 29], normal: [1, 0, 0] },
      bounds: { lo: [4.3, -13, 22], hi: [22, 21.5, 51] },
    };
    const cuts = table.sectionCuts!.map((c) =>
      c.section === S.RIGHT_TORSO ? plain : c,
    );
    const lost = sectionSubtree(S.RIGHT_TORSO, table.configuration);
    const faults: string[] = [];
    for (const model of releasedModels(id))
      for (const level of LEVELS) {
        const body = model.mesh(level);
        const { surfaces } = asInGame(body, lost, cuts);
        const gaps = newGaps(body, surfaces, G.Upper).length;
        if (gaps) faults.push(`${model.name} ${level}: ${gaps}`);
      }
    expect(faults).toEqual([]);
  });

  it.each([
    // A sword arm beside the hull, and a strip off the side of the nose: with a
    // cap they would be slabs.
    ['firestarter-fs9-oe', [S.LEFT_TORSO]],
    ['hauptmann-ha1-of', [S.LEFT_TORSO]],
    // A cannon on the torso that stays, cut lengthwise by the plane of the arm.
    ['victor-vtr-10s', [S.RIGHT_UPPER_ARM]],
    // The plain cut leaves one thin piece joined to the hull.
    ['jupiter-build-1', [S.RIGHT_UPPER_ARM]],
  ])('closes more of the %s and loses nothing', (id, roots) => {
    const [print] = releasedModels(id);
    for (const level of LEVELS) {
      const body = print.mesh(level);
      const cuts = defaultBipedSectionCuts(body);
      const lost = roots.flatMap((root) => sectionSubtree(root));
      const plain = segmentBodySurfaces(body, lost, cuts).surfaces;
      const { surfaces } = asInGame(body, lost, cuts);
      const gaps = newGaps(body, surfaces, G.Upper).length;
      expect(gaps).toBeGreaterThan(0);
      expect(gaps).toBeLessThan(newGaps(body, plain, G.Upper).length);
      expect(armor(surfaces)).toBeCloseTo(armor(plain), 1);
    }
  });

  it('excepts only prints that have no cuts of their own', () => {
    for (const id of Object.keys(UNREPAIRED)) {
      expect(releasedModels(id)).toHaveLength(1);
      expect(PREPARED_HARDPOINTS.table(id)).toBeUndefined();
    }
  });

  it('does not take a repair that leaves more of the Notos A open', () => {
    // The print has holes at this shoulder. The repair traces one more loop
    // there, but its cap opens 6 units more than the plain cut does.
    const [print] = releasedModels('notos-a');
    const body = print.mesh(LEVELS[0]);
    const cuts = defaultBipedSectionCuts(body);
    const { surfaces } = asInGame(body, [S.RIGHT_UPPER_ARM], cuts);
    const open = [...gapLengths(body, surfaces, G.Upper).values()];
    expect(open.reduce((sum, x) => sum + x, 0)).toBeLessThan(24.9);
  });

  it('does not count the cap of a scrap in favor of a repair', () => {
    // The Notos A with a thin box at the plane. Its back wall misses the rest
    // by a rounding step, so only the repair can close it, and that is undone.
    const [print] = releasedModels('notos-a');
    const cuts = defaultBipedSectionCuts(print.mesh(LEVELS[0]));
    const plane = cuts.find((x) => x.section === S.RIGHT_UPPER_ARM)!.plane;
    const [x0, x1] = [plane.point[0] - 0.5, plane.point[0] + 2];
    const positions = Float32Array.from(
      [32, 36].flatMap((z) => [x0, 1, z, x1, 1, z, x1, 5, z, x0, 5, z]),
    );
    const part = (indices: number[], shift = 0): IMiniatureSurface => ({
      group: G.Upper,
      material: MechPartMaterial.Armor,
      positions: positions.map((v, n) => (n % 3 === 1 ? v + shift : v)),
      normals: positions.map((_, n) => +(n % 3 === 2)),
      indices: Uint32Array.from(indices),
    });
    const [ends, back] = [
      [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4],
      [2, 3, 7, 2, 7, 6],
    ];
    const sides = [1, 2, 6, 1, 6, 5, 3, 0, 4, 3, 4, 7];
    const body = merge([
      ...print.mesh(LEVELS[0]),
      part([...ends, ...sides]),
      part(back, 2 ** -21),
    ]);
    const open = (surfaces: readonly IMiniatureSurface[]) =>
      [...gapLengths(body, surfaces, G.Upper).values()].reduce(
        (sum, x) => sum + x,
        0,
      );
    const lost = [S.RIGHT_UPPER_ARM];
    const plain = segmentBodySurfaces(body, lost, cuts).surfaces;
    const { surfaces } = asInGame(body, lost, cuts);
    expect(open(surfaces)).toBeLessThanOrEqual(open(plain));
  });
});
