/**
 * CLNT-6S carries no centre-torso weapon (pinned mm-data 50f7efef,
 * `3050U/Clint CLNT-6S.mtf`: weapons at lines 62-67, Center Torso crits at
 * lines 125-137). The Clint body is stripped of its centre-torso laser
 * housing, so an empty `ct-front` closes the trimmed cap with a flush armour
 * cover. A centre-torso weapon still sits in the socket, unchanged, and the
 * cover leaves with that section.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  type IChassisHardpointTable,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitClintLaser } from '../gallery/clintOutlets';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { expectListedGaps } from './listedGaps.test-support';

/** A medium mech sizes the guns on the lone test seat. */
const SIZING = { tonnage: 40 };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

/** Flush tolerance: the cover face may stand at most this far (model units)
 * in front of the chest armour plane, and never behind it. That plane leans
 * back about one degree while the seat faces straight ahead, and the trimmed
 * cap itself stands about 0.009 proud of it. The mech is 43 units tall. */
const FLUSH = 0.06;

const CT_VARIANTS = [
  'clint-clnt-1-2r',
  'clint-clnt-2-3t',
  'clint-clnt-2-3u',
  'clint-clnt-2-3ul',
  'clint-clnt-2-4t',
  'clint-clnt-3-3t',
  'clint-clnt-5u',
];
const EMPTY_CT = 'clint-clnt-6s';

/** The estimated envelope that seats every stock centre-torso laser. It must
 * not move at either level. */
const CT_FIT = {
  width: 1.7730535272462868,
  height: 1.7733249455309896,
  front: 1.6136488763115664,
  estimated: true as const,
};

describe('fitted barrel seat cover path', () => {
  const rest = {
    origin: [1, 2, 3] as const,
    forward: [0, 1, 0] as const,
    up: [0, 0, 1] as const,
    scale: 1.0368,
  };
  const bare: ISeatHardpoint = {
    id: 'ct-front',
    section: S.CENTER_TORSO,
    location: L.CENTER_TORSO,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    customOnly: true,
    collarFront: 1,
    anchor: { kind: HardpointAnchorKind.SEAT, seatId: 'ct-front', rest },
    barrelFit: CT_FIT,
  };
  const cover = { width: 1.89, height: 1.89, depth: 0.45, material: M.Armor };
  const covered = { ...bare, emptyCover: cover };

  it.each(LEVELS)(
    'draws a %s armour block from the heel to the cover face, with no podFace',
    (level) => {
      const { supports, weapons } = seatHardware(covered, [], level, SIZING);
      expect(weapons).toEqual([]);
      expect(supports.length).toBeGreaterThan(0);
      expect(supports.every((s) => s.material === M.Armor)).toBe(true);
      expect(supports.every((s) => s.group === G.Upper)).toBe(true);
      const { lo, hi } = groupBounds(supports, G.Upper);
      const s = rest.scale;
      const expected = {
        lo: [1 - (s * cover.width) / 2, 2, 3 - (s * cover.height) / 2],
        hi: [
          1 + (s * cover.width) / 2,
          2 + s * cover.depth,
          3 + (s * cover.height) / 2,
        ],
      };
      for (let i = 0; i < 3; i++) {
        expect(lo[i]).toBeCloseTo(expected.lo[i], 4);
        expect(hi[i]).toBeCloseTo(expected.hi[i], 4);
      }
    },
  );

  it.each(LEVELS)(
    'ignores the cover on %s while the seat holds a weapon',
    (level) => {
      for (const styles of [['laser.s2'], ['missile.srm.s1.r6']] as const) {
        const a = seatHardware(covered, styles, level, SIZING);
        const b = seatHardware(bare, styles, level, SIZING);
        expect(surfaceDigest(a.supports)).toBe(surfaceDigest(b.supports));
        expect(surfaceDigest(a.weapons.flat())).toBe(
          surfaceDigest(b.weapons.flat()),
        );
      }
      expect(
        seatHardware(covered, ['laser.s2'], level, SIZING).supports,
      ).toEqual([]);
      // One gun per connection point, with or without the cover.
      for (const seat of [covered, bare])
        expect(() =>
          seatHardware(seat, ['laser.s2', 'laser.s1'], level, SIZING),
        ).toThrow('One gun per connection point: ct-front');
    },
  );
});

async function prepared() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [...CT_VARIANTS, EMPTY_CT]);
  const result = await prepareBody(job, recipes, directory, false);
  const { record } = result;
  const rosters = new Map(
    await Promise.all(
      job.body.variantIds.map(
        async (id) => [id, await readGalleryRoster(id, C.BIPED)] as const,
      ),
    ),
  );
  const print = selectGalleryPrint(
    job,
    recipes,
    new Map([[record.stockId, rosters.get(record.stockId)!]]),
    directory,
  );
  return { record, rosters, print, tonnage: job.body.tonnage };
}
let source: ReturnType<typeof prepared> | undefined;

function upperSeam(
  table: IChassisHardpointTable,
  section: S,
  sign: number,
): number {
  const cut = table.sectionCuts!.find(
    (c) =>
      c.group === G.Upper &&
      c.section === section &&
      !c.bounds &&
      c.plane.normal[0] === sign,
  );
  if (!cut) throw Error('Missing ' + section + ' seam');
  return cut.plane.point[0];
}

for (const level of [MountLevel.Studio, MountLevel.Board])
  itWithModels(
    'covers the empty Clint centre torso flush on ' + level,
    async () => {
      const { record, rosters, print, tonnage } = await (source ??= prepared());
      const sizing = { tonnage };
      expect(record.variants.map((v) => v.stockId).sort()).toEqual(
        [...CT_VARIANTS, EMPTY_CT].sort(),
      );
      await expectListedGaps(record);
      expect(record.checks).toMatchObject({
        sections: true,
        custom: true,
        registration: true,
      });
      const { table, surfaceHash, stockPlacements } = record.levels[level];
      expect(hardpointTableErrors(table)).toEqual([]);
      const body = print[level].strip.surfaces;
      expect(surfaceDigest(body)).toBe(surfaceHash);
      const ct = table.hardpoints.find(
        (h) => h.id === 'ct-front',
      ) as ISeatHardpoint;
      // The centre-torso laser keeps its envelope and seat.
      expect(ct.barrelFit).toEqual(CT_FIT);
      expect(ct.emptyCover).toBeDefined();
      expect(ct.emptyCover!.material).toBe(M.Armor);
      expect(ct.emptyCover!.retainDoor).toBeUndefined();
      expect(ct.podFace).toBeUndefined();
      // A cap that no longer matches is refused, not skipped in silence.
      const { paired, strip } = print[level];
      const refit = (width: number, cuts = table.sectionCuts!) =>
        fitClintLaser(
          [{ ...ct, emptyCover: undefined }],
          { ...strip.estimatedLeftLaserSize!, width },
          {
            surfaces: body,
            geometry: print.geometry,
            cuts,
            level,
            sizing,
          },
        );
      const { width } = strip.estimatedLeftLaserSize!;
      expect(refit(width)).toEqual([ct]);
      expect(() => refit(width * 1.05)).toThrow('Clint chest cover');
      // So is a cover that would cross into either side torso.
      const contact = ct.anchor.rest.origin[0];
      for (const [section, sign] of [
        [S.LEFT_TORSO, -1],
        [S.RIGHT_TORSO, 1],
      ] as const) {
        const seam: readonly [number, number, number] = [
          contact + sign * 0.45 * width,
          0,
          0,
        ];
        const moved = table.sectionCuts!.map((c) =>
          c.section === section && c.group === G.Upper
            ? { ...c, plane: { ...c.plane, point: seam } }
            : c,
        );
        expect(() => refit(width, moved)).toThrow('Clint chest cover');
      }
      expect(stockPlacements.map((p) => p.hardpointId)).toContain('ct-front');

      // The trimmed cap and the armour plane just outside it.
      const cap = paired.find((r) => r.location === L.CENTER_TORSO)!;
      const [cx, capY, cz] = cap.center;
      const bareMesh = stripMesh(body, G.Upper);
      const ring = cap.width / 2 + 0.2;
      const armour = [
        [ring, 0],
        [-ring, 0],
        [0, ring],
        [0, -ring],
      ].map(([dx, dz]) => frontFace(bareMesh, undefined, cx + dx, cz + dz, 1));
      for (const a of armour)
        expect(bareMesh.materialByTriangle[a.triangle!]).toBe(M.Armor);
      const [east, west, north, south] = armour.map((a) => a.depth);
      const middle = (east + west + north + south) / 4;
      // Opposite samples of one flat plate share a midpoint.
      expect(Math.abs((east + west - north - south) / 2)).toBeLessThan(0.005);
      const plane = (x: number, z: number) =>
        middle +
        ((x - cx) * (east - west) + (z - cz) * (north - south)) / (2 * ring);
      expect(Math.abs(capY - middle)).toBeLessThan(0.02);
      expect(
        bareMesh.materialByTriangle[
          frontFace(bareMesh, undefined, cx, cz, 1).triangle!
        ],
      ).not.toBe(M.Armor);

      // The cover hides the whole cap, inside the torso seams.
      const coverMesh = seatHardware(ct, [], level, sizing).supports;
      const { lo, hi } = groupBounds(coverMesh, G.Upper);
      expect(lo[0]).toBeLessThan(cx - cap.width / 2);
      expect(hi[0]).toBeGreaterThan(cx + cap.width / 2);
      expect(lo[2]).toBeLessThan(cz - cap.height / 2);
      expect(hi[2]).toBeGreaterThan(cz + cap.height / 2);
      expect(lo[0]).toBeGreaterThan(upperSeam(table, S.LEFT_TORSO, -1));
      expect(hi[0]).toBeLessThan(upperSeam(table, S.RIGHT_TORSO, 1));
      // Flush with the armour, never sunk behind the cap.
      expect(hi[1]).toBeGreaterThan(capY + 0.005);
      expect(hi[1] - middle).toBeLessThan(FLUSH);

      const covers = (loadout: readonly IMiniatureMount[]) =>
        assembleCustomMount({
          tonnage,
          assetId: record.modelId,
          bodySurfaces: body,
          table,
          level,
          loadout,
        });
      const flushOverCap = (surfaces: readonly IMiniatureSurface[]) => {
        const mesh = stripMesh(surfaces, G.Upper);
        const n = 12;
        for (let i = 0; i <= n; i++)
          for (let j = 0; j <= n; j++) {
            const x = cx + (i / n - 0.5) * (cap.width - 0.02);
            const z = cz + (j / n - 0.5) * (cap.height - 0.02);
            const hit = frontFace(mesh, undefined, x, z, 1);
            expect([x, z, mesh.materialByTriangle[hit.triangle!]]).toEqual([
              x,
              z,
              M.Armor,
            ]);
            // In front of the leaning cap everywhere, not only at its center.
            const under = frontFace(bareMesh, undefined, x, z, 1).depth;
            expect(hit.depth - under).toBeGreaterThan(0.005);
            const proud = hit.depth - plane(x, z);
            expect(proud).toBeGreaterThan(0);
            expect(proud).toBeLessThan(FLUSH);
          }
      };

      // (a) CLNT-6S stock, through the runtime and the gallery's hardware.
      const empty = rosters.get(EMPTY_CT)!.loadout;
      expect(empty.some((m) => m.location === L.CENTER_TORSO)).toBe(false);
      const stock = covers(empty);
      expect(stock.emptyCovers).toEqual(['ct-front']);
      flushOverCap(stock.surfaces);

      // (c) A custom loadout without a centre-torso weapon behaves the same.
      const custom = rosters
        .get('clint-clnt-2-3t')!
        .loadout.filter((m) => m.location !== L.CENTER_TORSO);
      expect(custom.length).toBeGreaterThan(0);
      const swapped = covers(custom);
      expect(swapped.emptyCovers).toEqual(['ct-front']);
      flushOverCap(swapped.surfaces);

      // (b) A centre-torso weapon draws exactly what it drew before.
      const uncovered = { ...ct, emptyCover: undefined };
      const before = {
        ...table,
        hardpoints: table.hardpoints.map((h) => (h === ct ? uncovered : h)),
      };
      for (const id of CT_VARIANTS) {
        const loadout = rosters.get(id)!.loadout;
        expect(loadout.some((m) => m.location === L.CENTER_TORSO)).toBe(true);
        const now = covers(loadout);
        const old = assembleCustomMount({
          tonnage,
          assetId: record.modelId,
          bodySurfaces: body,
          table: before,
          level,
          loadout,
        });
        expect([id, now.emptyCovers]).toEqual([id, []]);
        expect(now.placements).toEqual(old.placements);
        expect(now.placements.some((p) => p.hardpointId === 'ct-front')).toBe(
          true,
        );
        expect([id, surfaceDigest(now.surfaces)]).toEqual([
          id,
          surfaceDigest(old.surfaces),
        ]);
      }

      // The cover leaves with the centre torso and survives every other loss.
      const roots = [
        ...new Set([
          ...table.sectionCuts!.map((c) => c.section),
          S.CENTER_TORSO,
        ]),
      ];
      for (const root of roots) {
        const omittedSections = sectionSubtree(root, C.BIPED);
        const lost = assembleCustomMount({
          tonnage,
          assetId: record.modelId,
          bodySurfaces: body,
          table,
          level,
          loadout: empty,
          omittedSections,
        });
        expect([root, lost.emptyCovers]).toEqual([
          root,
          omittedSections.includes(S.CENTER_TORSO) ? [] : ['ct-front'],
        ]);
      }
    },
    600000,
  );
