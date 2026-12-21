/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { selectedShells } from '../gallery/cutsShell';
import { readGalleryJobs } from '../gallery/inputs';
import { lightLegCuts } from '../gallery/lightLegCuts';
import { verifiedLegDetail } from '../gallery/lightLegDetail';
import { repairFragments } from '../gallery/repairFragments';
import { repairLegs } from '../gallery/repairLegs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const roots = [S.LEFT_THIGH, S.RIGHT_THIGH];
const lowerLeg = (section: S, z: number): ISectionCut => ({
  section,
  group: G.Lower,
  mode: Mode.CLIP_AND_CAP,
  clipBounds: true,
  bounds: { lo: [0, -4, 0], hi: [8, 4, 12] },
  plane: { point: [0, 0, z], normal: [0, 0, -1] },
});

function box(group: G, center: FrameVec3, size: FrameVec3): IMiniatureSurface {
  const geo = new BoxGeometry(...size).translate(...center);
  return {
    group,
    material: M.Armor,
    positions: Float32Array.from(geo.getAttribute('position').array),
    normals: Float32Array.from(geo.getAttribute('normal').array),
    indices: Uint32Array.from(geo.getIndex()!.array),
  };
}

it('distinguishes an embedded knee insert from a loose chip inside the same cuts', () => {
  const base = [
    box(G.Upper, [0, 0, 14], [8, 8, 4]),
    box(G.Lower, [-4, 0, 6], [4, 4, 12]),
    box(G.Lower, [4, 0, 6], [4, 4, 12]),
  ];
  const cuts = [
    lowerLeg(S.RIGHT_THIGH, 9),
    lowerLeg(S.RIGHT_SHIN, 5),
    lowerLeg(S.RIGHT_FOOT, 2),
  ];
  const chip = box(G.Upper, [4, 0, 5], [0.5, 0.5, 0.5]);
  const extra: ISectionCut = {
    group: G.Upper,
    section: S.RIGHT_THIGH,
    mode: Mode.REMOVE_SHELLS,
    plane: { point: [0, 0, 5.25], normal: [0, 0, -1] },
    bounds: { lo: [3.75, -0.25, 4.75], hi: [4.25, 0.25, 5.25] },
  };
  const all = [...cuts, extra];
  expect(verifiedLegDetail([...base, chip], all, extra)).toBe(true);
  // An identical box around the leg need not mean solid material at the knee.
  const hollow = [
    ...base.slice(0, 2),
    box(G.Lower, [4, -1.5, 6], [4, 1, 12]),
    box(G.Lower, [4, 1.5, 6], [4, 1, 12]),
    chip,
  ];
  expect(verifiedLegDetail(hollow, all, extra)).toBe(false);
  expect(verifiedLegDetail([...base, chip], [extra], extra)).toBe(false);
  expect(
    verifiedLegDetail([...base, { ...chip, material: M.Eye }], all, extra),
  ).toBe(false);
  expect(lightLegCuts('unreviewed', [...base, chip], cuts)).toBe(cuts);
});

for (const [ref, id] of [
  ['locust-lct-1v', 'locust-primitive'],
  ['urbanmech-um-r60', 'urbanmech-metro-1'],
  ['jenner-jr7-d', 'jenner-jr7-f'],
  ['assassin-asn-21', 'assassin-asn-21'],
] as const) {
  itWithModels(
    'follows both legs through the actual ' + id + ' pose at both levels',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([ref]);
      const asset = job.body.models.find((m) => m.id === id)!;
      const stock = asset.designId ?? ref;
      const print = selectGalleryPrint(
        { asset, body: { ...job.body, models: [asset], defaultModel: id } },
        recipes.map((r) =>
          r.referenceId === ref && r.models.some((m) => m.id === id)
            ? { ...r, default: id }
            : r,
        ),
        new Map([[stock, await readGalleryRoster(stock, C.BIPED)]]),
        directory,
      );
      expect(print.asset.id).toBe(id);
      for (const level of LEVELS) {
        const stripped = print[level].strip.surfaces;
        const raw = (
          print[level].cutPlan ?? galleryCutPlan(stripped, print.geometry)
        ).refined;
        // Board geometry already reunites one Jenner hip sliver before
        // seat fitting. Exercise the post-repair body used for damage.
        const repair =
          repairLegs(stripped, raw, C.BIPED) ??
          repairFragments(stripped, raw, C.BIPED);
        const body = repair?.surfaces ?? stripped;
        const original = repair?.cuts ?? raw;
        const digest = surfaceDigest(body);
        const cuts = lightLegCuts(id, body, original);
        expect(surfaceDigest(body)).toBe(digest);
        expect(lightLegCuts(id, body, cuts)).toEqual(cuts);
        for (const c of original) {
          if (
            !roots.includes(c.section) &&
            c.section !== S.LEFT_SHIN &&
            c.section !== S.RIGHT_SHIN
          )
            expect(cuts.find((next) => next.section === c.section)).toBe(c);
        }
        const lower = stripMesh(body, G.Lower);
        const upper = stripMesh(body, G.Upper);
        for (const [i, root] of roots.entries()) {
          const lost = sectionSubtree(root, C.BIPED);
          const active = cuts.filter((c) => lost.includes(c.section));
          const damage = segmentBodySurfaces(body, lost, cuts);
          expect(countOpenSeams(body, damage.surfaces, active)).toBe(0);
          const after = stripMesh(damage.surfaces, G.Lower);
          const extra = active.find((c) => c.group === G.Upper);
          const sections = extra ? selectedShells(body, upper, extra) : [];
          if (extra) {
            expect(verifiedLegDetail(body, cuts, extra)).toBe(true);
            const other = { ...extra, section: roots[1 - i] };
            expect(
              verifiedLegDetail(
                body,
                cuts.map((c) => (c === extra ? other : c)),
                other,
              ),
            ).toBe(false);
          }
          if (id === 'locust-primitive') {
            expect(after.shells).toHaveLength(1);
            expect(extra).toBeUndefined();
          } else if (id === 'urbanmech-metro-1') {
            expect(sections).toHaveLength(i ? 1 : 2);
            expect(after.shells).toHaveLength(i ? 13 : 14);
          } else if (id === 'jenner-jr7-f') {
            expect(sections).toHaveLength(i && level === 'board' ? 0 : 1);
            expect(damage.capTriangles).toBe(0);
            expect(after.shells).toHaveLength(lower.shells.length - 4);
            // A crossed shin can lose triangles and still have a closed seam.
            // Every surviving shell must be an unchanged original piece.
            for (const s of after.shells)
              expect(witnessedShell(lower, shellWitness(s))).toBeDefined();
            expect(
              after.shells.some(
                (s) => s.lo[2] < 0.0001 && (i ? s.hi[1] < 0 : s.lo[1] > 0),
              ),
            ).toBe(true);
          } else {
            expect(sections).toHaveLength(
              i ? (level === 'studio' ? 17 : 1) : 0,
            );
            if (!i && level === 'studio') expect(after.shells).toHaveLength(12);
          }
        }
      }
    },
    120000,
  );
}
