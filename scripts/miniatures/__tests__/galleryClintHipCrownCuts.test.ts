/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  ChassisSource,
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable } from '../gallery/refine';

import { galleryCutPlan } from '../gallery/cuts';
import { finalizeLimbCuts } from '../gallery/finalizeLimbCuts';
import { readGalleryJobs } from '../gallery/inputs';
import { verifiedLegDetail } from '../gallery/lightLegDetail';
import { mediumLegCuts } from '../gallery/mediumLegCuts';
import { matchesWaistRims } from '../gallery/moveShells';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { loseSections } from '../gallery/sectionLoss';
import { selectGalleryPrint, type IGalleryPrint } from '../gallery/selection';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 40;

const CLINT = 'clint-clnt-2-3t';
const DERVISH = 'dervish-dv-6m';
const CLINTS = [
  'clint-clnt-1-2r',
  'clint-clnt-2-3t',
  'clint-clnt-2-3u',
  'clint-clnt-2-3ul',
  'clint-clnt-2-4t',
  'clint-clnt-3-3t',
  'clint-clnt-5u',
  'clint-clnt-6s',
];
const roots = [S.LEFT_THIGH, S.RIGHT_THIGH] as const;
const shins = [S.LEFT_SHIN, S.RIGHT_SHIN] as const;
const seats = ['ll-front', 'rl-front'] as const;
type Body = readonly IMiniatureSurface[];
type Level = (typeof LEVELS)[number];

const clint = galleryPrintFixture('clint-clnt-1-2r', C.BIPED, CLINT);
const dervish = galleryPrintFixture(DERVISH, C.BIPED, DERVISH);

/** The body and the cuts the gallery finishes with for one detail level. */
async function finished(print: IGalleryPrint, level: Level) {
  const body = print[level].strip.surfaces;
  const original = (
    print[level].cutPlan ?? galleryCutPlan(body, print.geometry)
  ).refined;
  const start: GalleryTable = {
    version: 1,
    source: ChassisSource.GALLERY_CANDIDATE,
    configuration: C.BIPED,
    chassisId: print.asset.id,
    sections: original.map((c) => c.section),
    joints: [],
    hardpoints: [],
    sectionCuts: original,
  };
  const table = finalizeLimbCuts(start, body, [], [], () => []).table;
  return { body, original, table, cuts: table.sectionCuts! };
}

/** The cuts finalizing gives for another cut plan or body. */
function refit(
  table: GalleryTable,
  body: Body,
  sectionCuts: readonly ISectionCut[],
) {
  return finalizeLimbCuts({ ...table, sectionCuts }, body, [], [], () => [])
    .table.sectionCuts;
}

function thighOf(cuts: readonly ISectionCut[], side: number) {
  return cuts.find((c) => c.section === roots[side] && c.group === G.Lower)!;
}

/** The hip walls: the inner face of each leg's thigh box. */
function wallsOf(cuts: readonly ISectionCut[]) {
  return [thighOf(cuts, 0).bounds!.hi[0], thighOf(cuts, 1).bounds!.lo[0]];
}

/** The crown is the upper shell standing on the waist outside its thigh wall. */
function crownOf(body: Body, cuts: readonly ISectionCut[], side: number) {
  const wall = wallsOf(cuts)[side];
  const waist = groupBounds(body, G.Lower).hi[2];
  const upper = stripMesh(body, G.Upper);
  const found = upper.shells.filter(
    (s) => s.lo[2] === waist && (side ? s.lo[0] > wall : s.hi[0] < wall),
  );
  expect(found).toHaveLength(1);
  return { upper, shell: found[0] };
}

function crownCut(side: number, lo: number[], hi: number[]): ISectionCut {
  return {
    section: roots[side],
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    bounds: { lo: [lo[0], lo[1], lo[2]], hi: [hi[0], hi[1], hi[2]] },
    plane: { point: [0, 0, hi[2]], normal: [0, 0, -1] },
  };
}

function points(body: Body, group: G, keep: (x: number, z: number) => boolean) {
  const found = new Set<string>();
  for (const { group: owner, positions: p, indices } of body) {
    if (owner !== group) continue;
    for (const v of indices)
      if (keep(p[3 * v], p[3 * v + 2]))
        found.add(pointKey(p[3 * v], p[3 * v + 1], p[3 * v + 2]));
  }
  return found;
}

/** Each face of one group, with its corners. */
function faces(body: Body, group: G) {
  const found = new Map<string, number[][]>();
  for (const { group: owner, material, positions: p, indices } of body) {
    if (owner !== group) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [0, 1, 2].map((j) => {
        const v = indices[i + j];
        return [p[3 * v], p[3 * v + 1], p[3 * v + 2]];
      });
      let key =
        material + corners.map((c) => pointKey(c[0], c[1], c[2])).join(';');
      // A print can repeat a face; count every copy.
      while (found.has(key)) key += '+';
      found.set(key, corners);
    }
  }
  return found;
}

function shellKey(mesh: IStripMesh, triangles: readonly number[]) {
  const p = mesh.positions;
  return triangles
    .map((t) =>
      [0, 1, 2]
        .map((j) => {
          const v = mesh.indices[3 * t + j];
          return pointKey(p[3 * v], p[3 * v + 1], p[3 * v + 2]);
        })
        .join(';'),
    )
    .sort()
    .join('|');
}

/** Shells of `after` that are not untouched shells of `before`. */
function changedShells(before: Body, after: Body, group: G) {
  const old = stripMesh(before, group);
  const known = new Set(old.shells.map((s) => shellKey(old, s.triangles)));
  const mesh = stripMesh(after, group);
  return mesh.shells.filter((s) => !known.has(shellKey(mesh, s.triangles)));
}

const LOSSES: readonly (readonly [string, readonly number[], readonly S[]])[] =
  [
    ['left leg', [0], []],
    ['right leg', [1], []],
    ['both legs', [0, 1], []],
    ['left leg and left torso', [0], [S.LEFT_TORSO]],
    ['right leg and right torso', [1], [S.RIGHT_TORSO]],
  ];

for (const level of LEVELS) {
  itWithModels(
    'leaves no stub of a lost Clint leg at ' + level,
    async () => {
      const print = await clint();
      expect(print.asset.id).toBe(CLINT);
      const { body, cuts } = await finished(print, level);
      const digest = surfaceDigest(body);
      const walls = wallsOf(cuts);
      expect(walls[1] - walls[0]).toBeGreaterThan(7.5);
      expect(walls[1] - walls[0]).toBeLessThan(9);
      const waist = groupBounds(body, G.Lower).hi[2];
      const beyond = (side: number, x: number) =>
        (side ? x - walls[1] : walls[0] - x) > 1e-3;

      // First, the main stub: lower-group thigh left on the hip.
      for (const side of [0, 1]) {
        const knee = cuts.find((c) => c.section === shins[side])!.plane
          .point[2];
        const { after } = loseSections(body, [roots[side]], cuts, C.BIPED);
        const stubVertices = points(
          after,
          G.Lower,
          (x, z) => beyond(side, x) && z > knee && z <= waist,
        ).size;
        expect({ side, stubVertices }).toEqual({ side, stubVertices: 0 });
      }

      const crowns = [0, 1].map((side) => crownOf(body, cuts, side));
      const intactUpper = stripMesh(body, G.Upper);
      for (const [name, sides, torsos] of LOSSES) {
        const { after: damaged, selected } = loseSections(
          body,
          [...torsos, ...sides.map((s) => roots[s])],
          cuts,
          C.BIPED,
        );
        // The same losses with both legs kept.
        const without = loseSections(body, torsos, cuts, C.BIPED).after;
        const open = countOpenSeams(body, damaged, selected);
        expect({ name, open }).toEqual({ name, open: 0 });

        // Lower group: everything beyond a lost wall goes, nothing else.
        for (const side of sides)
          expect(points(damaged, G.Lower, (x) => beyond(side, x)).size).toBe(0);
        const kept = points(damaged, G.Lower, () => true);
        const stays = points(body, G.Lower, (x) =>
          sides.every((side) => !beyond(side, x)),
        );
        expect([...stays].filter((p) => !kept.has(p))).toEqual([]);

        // Upper group: only the lost crowns leave.
        const before = faces(without, G.Upper);
        const after = faces(damaged, G.Upper);
        expect([...after.keys()].filter((f) => !before.has(f))).toEqual([]);
        const boxes = sides.map((s) => crowns[s].shell);
        const inLostCrown = (corners: number[][]) =>
          boxes.some((box) =>
            corners.every((c) =>
              c.every((v, i) => v >= box.lo[i] && v <= box.hi[i]),
            ),
          );
        expect(
          [...before].filter(
            ([f, corners]) => !after.has(f) && !inLostCrown(corners),
          ),
        ).toEqual([]);
        const upperPoints = points(damaged, G.Upper, () => true);
        for (const side of sides) {
          const { upper, shell } = crowns[side];
          const crown = shell.triangles.flatMap((t) =>
            [0, 1, 2].map((j) => {
              const v = upper.indices[3 * t + j];
              const p = upper.positions;
              return pointKey(p[3 * v], p[3 * v + 1], p[3 * v + 2]);
            }),
          );
          expect(crown.filter((p) => upperPoints.has(p))).toEqual([]);
        }
        if (!torsos.length)
          expect(after.size).toBe(
            before.size -
              sides.reduce((n, s) => n + crowns[s].shell.triangles.length, 0),
          );

        // No loose piece: apart from the hull, only untouched shells remain.
        const lower = stripMesh(damaged, G.Lower);
        const hull = Math.max(...lower.shells.map((s) => s.triangles.length));
        expect(
          changedShells(body, damaged, G.Lower).filter(
            (s) => s.triangles.length !== hull,
          ),
        ).toEqual([]);
        expect(changedShells(without, damaged, G.Upper)).toEqual([]);
        if (sides.length === 2) expect(lower.shells).toHaveLength(1);
        // The crown of a kept leg still meets the pelvis at the waist.
        else
          expect(
            matchesWaistRims(
              intactUpper,
              new Set([crowns[1 - sides[0]].shell.id]),
              lower,
              waist,
            ),
          ).toBe(true);
      }
      expect(segmentBodySurfaces(body, [], cuts).surfaces).toBe(body);
      expect(surfaceDigest(body)).toBe(digest);
      const check = createSectionGeometryCheck(body);
      for (const cut of cuts.filter((c) => roots.some((r) => r === c.section)))
        expect(check(cut)).toEqual([]);
    },
    300000,
  );

  itWithModels(
    'fits one hinged thigh cut per side of the Clint at ' + level,
    async () => {
      const { body, original, table, cuts } = await finished(
        await clint(),
        level,
      );
      // The shared medium fit leaves the Clint alone.
      expect(mediumLegCuts(CLINT, body, original)).toBe(original);
      const waist = groupBounds(body, G.Lower).hi[2];
      const walls = wallsOf(cuts);
      for (const side of [0, 1]) {
        const owned = cuts.filter((c) => c.section === roots[side]);
        const lower = owned.filter((c) => c.group === G.Lower);
        expect(lower).toHaveLength(1);
        expect(owned.filter((c) => c.group === G.Upper)).toHaveLength(1);
        expect(lower[0].plane).toEqual({
          point: [walls[side], 0, waist],
          normal: [(side ? 1 : -1) * Math.SQRT1_2, 0, -Math.SQRT1_2],
        });
      }
      expect(cuts.filter((c) => c.plane.normal[1] === -0.6)).toEqual([]);
      for (const cut of original)
        if (!roots.some((r) => r === cut.section)) expect(cuts).toContain(cut);
      // A second pass changes nothing.
      expect(finalizeLimbCuts(table, body, [], [], () => []).table).toBe(table);

      // Incomplete cuts, no waist and no measurable hip are all refused.
      const incomplete = original.filter((c) => c.section !== S.LEFT_SHIN);
      expect(refit(table, body, incomplete)).toBe(incomplete);
      for (const group of [G.Lower, G.Upper])
        expect(
          refit(
            table,
            body.filter((s) => s.group === group),
            original,
          ),
        ).toBe(original);
      const center = thighOf(original, 0).bounds!.hi[0];
      const open = body.map((s) => {
        if (s.group !== G.Lower) return s;
        const p = s.positions;
        const indices: number[] = [];
        for (let i = 0; i < s.indices.length; i += 3) {
          const t = [0, 1, 2].map((j) => s.indices[i + j]);
          const x = t.map((v) => p[3 * v]);
          const below = t.some((v) => p[3 * v + 2] < waist - 1e-6);
          if (!(below && Math.min(...x) <= center && Math.max(...x) >= center))
            indices.push(...t);
        }
        return { ...s, indices: new Uint32Array(indices) };
      });
      expect(groupBounds(open, G.Lower).hi[2]).toBe(waist);
      expect(groupBounds(open, G.Lower).lo[2]).toBe(
        groupBounds(body, G.Lower).lo[2],
      );
      expect(refit(table, open, original)).toBe(original);
    },
    300000,
  );

  itWithModels(
    'owns exactly the re-derived Clint crown at ' + level,
    async () => {
      const { body, original, cuts } = await finished(await clint(), level);
      const lowerOnly = cuts.filter(
        (c) => c.group !== G.Upper || !roots.some((r) => r === c.section),
      );
      for (const side of [0, 1]) {
        const { shell, upper } = crownOf(body, cuts, side);
        const good = crownCut(side, shell.lo, shell.hi);
        const verify = (
          extra: ISectionCut,
          rest: readonly ISectionCut[] = [...lowerOnly, extra],
          id = CLINT,
        ) => verifiedLegDetail(body, rest, extra, id);
        expect(verify(good)).toBe(true);
        expect(cuts).toContainEqual(good);
        // A thigh that is not hinged at the waist owns no crown.
        expect(verify(good, [...original, good])).toBe(false);
        // A different upper shell, and each leg claiming the other's crown.
        const other = upper.shells.find(
          (s) => s.id !== shell.id && s.lo[2] !== shell.lo[2],
        )!;
        expect(verify(crownCut(side, other.lo, other.hi))).toBe(false);
        expect(verify({ ...good, section: roots[1 - side] })).toBe(false);
        // The guards both chassis paths share.
        expect(verify({ ...good, bounds: undefined })).toBe(false);
        expect(verify({ ...good, group: G.Lower })).toBe(false);
        expect(verify({ ...good, mode: Mode.CLIP_AND_CAP })).toBe(false);
        expect(verify(good, [...lowerOnly, good, { ...good }])).toBe(false);
        expect(verify(good, lowerOnly)).toBe(false);
        const { lo, hi } = good.bounds!;
        const { point, normal } = good.plane;
        for (const axis of [0, 1, 2]) {
          const nudge = (v: readonly number[]): [number, number, number] => [
            v[0] + (axis === 0 ? 0.01 : 0),
            v[1] + (axis === 1 ? 0.01 : 0),
            v[2] + (axis === 2 ? 0.01 : 0),
          ];
          for (const changed of [
            { ...good, bounds: { lo: nudge(lo), hi } },
            { ...good, bounds: { lo, hi: nudge(hi) } },
            { ...good, plane: { point: nudge(point), normal } },
            { ...good, plane: { point, normal: nudge(normal) } },
          ])
            expect(verify(changed)).toBe(false);
        }
        expect(verify(good, undefined, DERVISH)).toBe(false);
      }
    },
    300000,
  );
}

itWithModels(
  'owns no crown above an unhinged thigh, even under the Clint chassis ID',
  async () => {
    const print = await dervish();
    for (const level of LEVELS) {
      const { body, cuts } = await finished(print, level);
      // The Dervish keeps its hip crowns: no second thigh cut is added.
      expect(
        cuts.filter(
          (c) => c.group === G.Upper && roots.some((r) => r === c.section),
        ),
      ).toEqual([]);
      for (const side of [0, 1]) {
        const { shell } = crownOf(body, cuts, side);
        const analog = crownCut(side, shell.lo, shell.hi);
        expect(verifiedLegDetail(body, [...cuts, analog], analog, CLINT)).toBe(
          false,
        );
      }
    }
  },
  300000,
);

/** The whole gallery pipeline, with every check it runs on a candidate. */
async function prepared() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], CLINTS);
  const { record } = await prepareBody(job, recipes, directory, false);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const print = selectGalleryPrint(
    job,
    recipes,
    new Map([[record.stockId, rosters.get(record.stockId)!]]),
    directory,
  );
  return { record, rosters, print };
}
let source: ReturnType<typeof prepared> | undefined;

for (const level of LEVELS) {
  itWithModels(
    'takes each Clint leg weapon with its own leg at ' + level,
    async () => {
      const { record, rosters, print } = await (source ??= prepared());
      expect(record.checks).toMatchObject({
        sections: true,
        custom: true,
        registration: true,
      });
      await expectListedGaps(record);
      const { table, surfaceHash } = record.levels[level];
      const body = print[level].strip.surfaces;
      expect(surfaceDigest(body)).toBe(surfaceHash);
      expect(
        table.sectionCuts!.filter(
          (c) => c.group === G.Upper && roots.some((r) => r === c.section),
        ),
      ).toHaveLength(2);

      const gun = rosters
        .get(CLINT)!
        .loadout.find((m) => m.location === L.CENTER_TORSO)!;
      const mounts: IMiniatureMount[] = [L.LEFT_LEG, L.RIGHT_LEG].map(
        (location) => ({
          ...gun,
          instanceId: 'leg-' + location,
          location,
          isRearMounted: false,
        }),
      );
      const draw = (
        loadout: readonly IMiniatureMount[],
        omittedSections: readonly S[],
      ) =>
        assembleCustomMount({
          tonnage: TONNAGE,
          assetId: record.modelId,
          level,
          bodySurfaces: body,
          table,
          loadout,
          omittedSections,
        });
      const hardpoints = (result: ReturnType<typeof draw>) =>
        result.placements.map((p) => p.hardpointId).sort();
      expect(hardpoints(draw(mounts, []))).toEqual([...seats]);
      for (const side of [0, 1]) {
        const lost = sectionSubtree(roots[side], C.BIPED);
        const damaged = draw(mounts, lost);
        expect(hardpoints(damaged)).toEqual([seats[1 - side]]);
        const digest = surfaceDigest(damaged.surfaces);
        expect(digest).toBe(
          surfaceDigest(draw([mounts[1 - side]], lost).surfaces),
        );
        expect(digest).not.toBe(surfaceDigest(draw([], lost).surfaces));
      }
      const both = roots.flatMap((r) => sectionSubtree(r, C.BIPED));
      expect(hardpoints(draw(mounts, both))).toEqual([]);
      expect(surfaceDigest(draw(mounts, both).surfaces)).toBe(
        surfaceDigest(draw([], both).surfaces),
      );
    },
    600000,
  );
}
