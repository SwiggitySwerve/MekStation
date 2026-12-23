/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  omittedSectionsForLocations,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { verifiedLegDetail } from '../gallery/lightLegDetail';
import { measureLevel } from '../gallery/measure';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'orion-on1-k';
const load = galleryPrintFixture(id);
const thighs = [S.LEFT_THIGH, S.RIGHT_THIGH];

/** Both levels through the whole gallery measurement, so a cut that is not
 * registered there cannot pass. Board sockets follow the studio seats. */
async function measure() {
  const print = await load();
  const { geometry, asset, stockId, stock } = print;
  const { body } = readGalleryJobs([id]).jobs[0];
  const input = {
    asset,
    geometry,
    body,
    stockId,
    loadouts: stock.map((row) => row.roster.loadout),
    views: false,
  };
  const studio = await measureLevel(input, MountLevel.Studio, print.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    print.board,
    studio.record.table.hardpoints,
  );
  return { studio, board };
}
let measured: ReturnType<typeof measure> | undefined;
const bodies = () => (measured ??= measure());

function faces(
  surfaces: readonly IMiniatureSurface[],
  group: G,
): readonly string[] {
  return surfaces
    .filter((s) => s.group === group)
    .flatMap((s) =>
      Array.from({ length: s.indices.length / 3 }, (_, t) =>
        [0, 1, 2]
          .map((k) => {
            const v = 3 * s.indices[3 * t + k];
            return pointKey(
              s.positions[v],
              s.positions[v + 1],
              s.positions[v + 2],
            );
          })
          .sort()
          .join('|'),
      ),
    );
}

function shellFaces(mesh: IStripMesh, shell: IStripMesh['shells'][number]) {
  return shell.triangles.map((t) =>
    [0, 1, 2]
      .map((k) => {
        const v = 3 * mesh.indices[3 * t + k];
        return pointKey(
          mesh.positions[v],
          mesh.positions[v + 1],
          mesh.positions[v + 2],
        );
      })
      .sort()
      .join('|'),
  );
}

itWithModels(
  'takes the hip block of the studio upper mesh with its leg',
  async () => {
    const { studio, board } = await bodies();
    // The oracle is the other level: the board mesh keeps the same block in
    // its lower group, where it already leaves with the leg.
    const upper = stripMesh(studio.surfaces, G.Upper);
    const lower = stripMesh(board.surfaces, G.Lower);
    const blocks = upper.shells.filter((s) =>
      lower.shells.some((t) =>
        [0, 1, 2].every(
          (k) =>
            Math.abs(t.lo[k] - s.lo[k]) < 0.6 &&
            Math.abs(t.hi[k] - s.hi[k]) < 0.6,
        ),
      ),
    );
    expect(blocks).toHaveLength(2);
    const cuts = studio.record.table.sectionCuts!;
    const before = faces(studio.surfaces, G.Upper);
    for (const [location, side] of [
      [L.LEFT_LEG, -1],
      [L.RIGHT_LEG, 1],
    ] as const) {
      const block = blocks.find((s) => side * s.lo[0] > 0)!;
      const omitted = omittedSectionsForLocations([location], C.BIPED);
      const loss = segmentBodySurfaces(studio.surfaces, omitted, cuts);
      const kept = new Set(faces(loss.surfaces, G.Upper));
      const gone = shellFaces(upper, block);
      expect(gone.filter((f) => kept.has(f))).toHaveLength(0);
      // Nothing else of the upper body leaves with a leg.
      expect(faces(loss.surfaces, G.Upper)).toHaveLength(
        before.length - gone.length,
      );
      // The hip drum the block sat beside stays. The sculpt leaves a hairline
      // of 0.02 between the drum's rim and the block's inner face.
      const face = Math.abs(side < 0 ? block.hi[0] : block.lo[0]);
      expect(
        stripMesh(loss.surfaces, G.Lower).shells.filter(
          (s) =>
            (side < 0 ? -s.lo[0] : s.hi[0]) > face - 0.1 &&
            s.hi[2] > block.lo[2],
        ),
      ).not.toHaveLength(0);
    }
    expect(studio.record.sectionIssues).toEqual([]);
    expect(board.record.sectionIssues).toEqual([]);
  },
  600000,
);

itWithModels(
  'accepts only the derived hip selector, only on the Orion studio body',
  async () => {
    const { studio, board } = await bodies();
    const hips = (cuts: readonly ISectionCut[]) =>
      cuts.filter((c) => c.group === G.Upper && thighs.includes(c.section));
    const cuts = studio.record.table.sectionCuts!;
    expect(hips(cuts)).toHaveLength(2);
    expect(hips(board.record.table.sectionCuts!)).toEqual([]);
    for (const cut of hips(cuts)) {
      expect(cut.mode).toBe(Mode.REMOVE_SHELLS);
      expect(verifiedLegDetail(studio.surfaces, cuts, cut, id)).toBe(true);
      const larger: ISectionCut = {
        ...cut,
        bounds: {
          lo: [cut.bounds!.lo[0] - 0.5, cut.bounds!.lo[1], cut.bounds!.lo[2]],
          hi: cut.bounds!.hi,
        },
      };
      const widened = cuts.map((c) => (c === cut ? larger : c));
      expect(verifiedLegDetail(studio.surfaces, widened, larger, id)).toBe(
        false,
      );
      expect(
        verifiedLegDetail(studio.surfaces, cuts, cut, id + '-alternate'),
      ).toBe(false);
      // Another body: the board mesh has no such block in its upper group.
      expect(verifiedLegDetail(board.surfaces, cuts, cut, id)).toBe(false);
      // One detail selector per thigh.
      const twice = [...cuts, { ...cut }];
      expect(verifiedLegDetail(studio.surfaces, twice, cut, id)).toBe(false);
    }
    // No loss other than a leg is changed by the two selectors.
    const rest = cuts.filter((c) => !hips(cuts).includes(c));
    for (const location of [
      L.HEAD,
      L.LEFT_TORSO,
      L.RIGHT_TORSO,
      L.LEFT_ARM,
      L.RIGHT_ARM,
    ]) {
      const omitted = omittedSectionsForLocations([location], C.BIPED);
      const after = (list: readonly ISectionCut[]) =>
        surfaceDigest(
          segmentBodySurfaces(studio.surfaces, omitted, list).surfaces,
        );
      expect(after(cuts)).toBe(after(rest));
    }
  },
  600000,
);

/** The round shoulder rim each arm ball sits in, read off the sculpt: the way
 * it faces, in degrees below level, and how far out it lies along that way. */
const RIMS = [
  { arm: L.LEFT_ARM, side: -1, angle: 39.31, offset: -16.49 },
  { arm: L.RIGHT_ARM, side: 1, angle: 29.34, offset: -9.26 },
] as const;

itWithModels(
  'leaves a flat shoulder rim, not a ring of teeth, where an arm was',
  async () => {
    const { studio, board } = await bodies();
    const seen = [studio, board].flatMap(({ surfaces, record }) =>
      RIMS.map(({ arm, side, angle, offset }) => {
        const a = (angle * Math.PI) / 180;
        const omitted = omittedSectionsForLocations([arm], C.BIPED);
        const left = segmentBodySurfaces(
          surfaces,
          omitted,
          record.table.sectionCuts!,
        ).surfaces;
        // How far the shoulder still stands out past its rim.
        let past = -Infinity;
        for (const { group, positions: p, indices } of left)
          if (group === G.Upper)
            for (const i of Array.from(indices)) {
              const x = side * p[3 * i],
                z = p[3 * i + 2];
              if (x > 10.5 && z > 36.5)
                past = Math.max(
                  past,
                  x * Math.cos(a) - z * Math.sin(a) - offset,
                );
            }
        return { arm, past, flat: past > -0.2 && past < 0.12 };
      }),
    );
    expect(seen.filter((s) => !s.flat)).toEqual([]);
    expect(studio.record.sectionIssues).toEqual([]);
    expect(board.record.sectionIssues).toEqual([]);
  },
  600000,
);

itWithModels(
  'trims the shoulder rim with its own arm only',
  async () => {
    const { studio, board } = await bodies();
    for (const { surfaces, record } of [studio, board]) {
      const cuts = record.table.sectionCuts!;
      const trims = cuts.filter(
        (c) =>
          c.mode === Mode.CLIP_AND_CAP &&
          [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM].includes(c.section),
      );
      expect(trims.map((c) => c.section)).toEqual([
        S.LEFT_UPPER_ARM,
        S.RIGHT_UPPER_ARM,
      ]);
      const rest = cuts.filter((c) => !trims.includes(c));
      // With its side torso the whole shoulder is gone, so nothing is trimmed.
      for (const location of [
        L.HEAD,
        L.LEFT_TORSO,
        L.RIGHT_TORSO,
        L.LEFT_LEG,
        L.RIGHT_LEG,
      ]) {
        const omitted = omittedSectionsForLocations([location], C.BIPED);
        const after = (list: readonly ISectionCut[]) =>
          surfaceDigest(segmentBodySurfaces(surfaces, omitted, list).surfaces);
        expect(after(cuts)).toBe(after(rest));
      }
    }
  },
  600000,
);
