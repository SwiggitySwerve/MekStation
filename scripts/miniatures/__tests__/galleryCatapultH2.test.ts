/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  describeWithModels,
  itWithModels,
} from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICatapultCandidate } from '../gallery/catapultCarrier';

import { prepareCatapultH2 } from '../gallery/catapultH2';
import { detailComparison } from '../gallery/registration';
import { readGalleryRoster } from '../gallery/rosters';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { ShellContacts } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';
import {
  damage,
  expectDrumOnly,
  HIP_DRUMS,
  vertices,
} from './catapult.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'catapult-cplt-h2';
const asset = stockModel(id)!;

/** Surface area of a shell, unchanged by how its faces are split. */
function area(
  { positions: p, indices }: ReturnType<typeof stripMesh>,
  triangles: readonly number[],
): number {
  let sum = 0;
  for (const t of triangles) {
    const [a, b, c] = [0, 1, 2].map((j) => 3 * indices[3 * t + j]);
    const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]),
      v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    sum +=
      Math.hypot(
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ) / 2;
  }
  return sum;
}

it('requires the exact H2 design and both measured conversions', async () => {
  await expect(prepareCatapultH2(asset, 'catapult-cplt-c1')).rejects.toThrow(
    /identity/i,
  );
  for (const changed of [
    { ...asset, designId: 'catapult-cplt-c1' },
    { ...asset, board: { ...asset.board, sha256: asset.studio.sha256 } },
    { ...asset, studio: { ...asset.studio, sha256: asset.board.sha256 } },
  ])
    await expect(prepareCatapultH2(changed, id)).rejects.toThrow(/identity/i);
});

itWithModels(
  'restores the H2 PPC, eight individual rocket banks and twin chin lasers on their own sections',
  async () => {
    const result = await prepareCatapultH2(asset, id);
    expect(result).toMatchObject({ stockId: id, modelId: id, approved: false });
    const comparison = detailComparison(
      result.levels.studio.table.hardpoints,
      result.levels.board.table.hardpoints,
    );
    expect(comparison).toHaveLength(11);
    expect(comparison.filter((row) => row.issue)).toEqual([]);
    const { loadout } = await readGalleryRoster(
      id,
      result.levels.studio.table.configuration,
    );
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const {
        original,
        stock,
        body,
        table,
        empty,
        pieces,
        hardware,
        assemble,
        stockIssues,
        sectionIssues,
      } = result.levels[level];
      expect(stockIssues).toEqual([]);
      expect(sectionIssues).toEqual([]);
      expect(table.chassisId).toBe(id);
      expect(stock.placements).toHaveLength(11);
      expect(new Set(stock.placements.map((p) => p.instanceId)).size).toBe(11);
      expect(empty.placements).toEqual([]);
      expect(surfaceDigest(empty.surfaces)).toBe(surfaceDigest(body));
      const banks = pieces.filter((p) => p.style === 'rocket.s3.r20');
      expect(banks.map((p) => p.seat.location)).toEqual([
        L.LEFT_ARM,
        L.RIGHT_ARM,
        L.RIGHT_ARM,
        L.RIGHT_ARM,
        L.LEFT_TORSO,
        L.LEFT_TORSO,
        L.RIGHT_TORSO,
        L.RIGHT_TORSO,
      ]);
      for (const { seat, style } of banks) {
        const mouths = hardware(seat, [style], level).mouths!;
        expect(mouths).toHaveLength(20);
        expect(new Set(mouths.map((m) => m.origin.join(','))).size).toBe(20);
        expect(
          mouths.every(
            (m) =>
              m.radius > 0 &&
              m.direction.every((v, i) => v === seat.anchor.rest.forward[i]),
          ),
        ).toBe(true);
        const pitch =
          seat.location === L.LEFT_ARM
            ? -0.06194
            : seat.location === L.RIGHT_ARM
              ? 0.0918
              : 0;
        expect(seat.anchor.rest.forward[2]).toBeCloseTo(pitch, 3);
        const local = invertFrame(seat.anchor.rest);
        const grid = mouths.map((m) => applyFrame(local, m.origin));
        const span = (i: number) =>
          Math.max(...grid.map((p) => p[i])) -
          Math.min(...grid.map((p) => p[i]));
        const portrait =
          seat.id.endsWith('-outboard') || seat.id.endsWith('-cheek');
        expect(span(portrait ? 2 : 0)).toBeCloseTo(4.99, 1);
        expect(span(portrait ? 0 : 2)).toBeGreaterThan(3.6);
        expect(span(portrait ? 0 : 2)).toBeLessThan(3.8);
        expect(span(1)).toBeLessThan(0.001);
        expect(mouths.every((m) => Math.abs(m.radius - 0.47) < 0.02)).toBe(
          true,
        );
        if (seat.id.endsWith('-cheek')) {
          expect(seat.emptyCover).toBeUndefined();
          expect(seat.barrelFit?.sleeveWells).toBe(20);
        } else {
          expect(seat.emptyCover?.retainDoor).toBe(true);
          expect(seat.podFace?.front).toBeCloseTo(grid[0][1], 4);
          expect(seat.barrelFit).toBeUndefined();
        }
      }
      // A launcher plate is not a second PPC bore. Losing the PPC must
      // leave its socket empty and the original outboard bank in place.
      const ppc = pieces.find((p) => p.style === 'ppc.s2')!;
      const rocket = banks.find((p) => p.seat.location === L.LEFT_ARM)!;
      const withoutPpc = assembleCustomMount(
        {
          assetId: id,
          level,
          table,
          bodySurfaces: body,
          loadout: loadout.filter((w) => w.instanceId !== ppc.key),
        },
        hardware,
      );
      expect(withoutPpc.placements).toEqual(
        stock.placements.filter((p) => p.instanceId !== ppc.key),
      );
      const swap = assembleCustomMount(
        {
          assetId: id,
          level,
          table,
          bodySurfaces: body,
          loadout: loadout.map((w) =>
            w.instanceId === rocket.key
              ? {
                  instanceId: 'swap',
                  location: L.LEFT_ARM,
                  equipmentId: 'large-laser',
                  name: 'Large Laser',
                  isRearMounted: false,
                }
              : w,
          ),
        },
        hardware,
      );
      expect(
        swap.placements.find((p) => p.instanceId === 'swap'),
      ).toMatchObject({ hardpointId: 'left-outboard', style: 'laser.s3' });
      const print = stripMesh(original, G.Upper);
      // A wall that trims a shell leaves one new, shorter shell behind.
      const absent = (surfaces: typeof original, trimmed = 0) => {
        const current = stripMesh(surfaces, G.Upper);
        const missing = print.shells
          .filter((s) => !witnessedShell(current, shellWitness(s)))
          .map((s) => s.id);
        expect(current.shells.length + missing.length).toBe(
          print.shells.length + trimmed,
        );
        return missing;
      };
      const board = level === MountLevel.Board;
      const i = Number(board);
      // Only the right cheek has a welded face in Studio. The right hatch
      // and its hinge stay on the bare hull until that arm is lost.
      const leftWeapons = [27 + i, 30 + i, 34 + i, 35 + i];
      const rightWeapons = [26 + i, 32 + i, 33 + i];
      const leftRacks = [11, 24, 25 + i];
      const rightRacks = board ? [10, 23, 25] : [10, 23];
      const leftArm = [12, 13, 18, ...leftWeapons];
      const rightArm = [14, 15, 16, 17, 31 + i, ...rightWeapons];
      expect(absent(stock.surfaces)).toEqual([]);
      expect(absent(body)).toEqual(
        [
          ...leftWeapons,
          ...rightWeapons,
          ...leftRacks,
          ...rightRacks,
          21,
          22,
        ].sort((a, b) => a - b),
      );
      // A side torso trims the hull. The wall plane also splits faces of the
      // hip trim under it (19, 20): that keeps its surface, checked below, but
      // reads as a new shell.
      for (const [section, count, lost, trimmed] of [
        [S.LEFT_UPPER_ARM, 9, leftArm, 0],
        [S.RIGHT_UPPER_ARM, 8, rightArm, 0],
        [S.LEFT_TORSO, 7, [0, ...leftArm, 4, 5, 9, ...leftRacks, 19], 2],
        [S.RIGHT_TORSO, 6, [0, ...rightArm, 6, 7, 8, ...rightRacks, 20], 2],
      ] as const) {
        const damaged = assemble([section]);
        expect(damaged.placements).toHaveLength(count);
        expect(absent(damaged.surfaces, trimmed)).toEqual(
          [...lost].sort((a, b) => a - b),
        );
      }
      for (const [section, n] of [
        [S.LEFT_TORSO, 19],
        [S.RIGHT_TORSO, 20],
      ] as const) {
        const mesh = stripMesh(assemble([section]).surfaces, G.Upper);
        const trim = print.shells[n];
        const kept = mesh.shells.find(
          (s) =>
            String(s.lo) === String(trim.lo) &&
            String(s.hi) === String(trim.hi),
        );
        expect(kept).toBeDefined();
        expect(area(mesh, kept!.triangles)).toBeCloseTo(
          area(print, trim.triangles),
          3,
        );
      }
      const headless = assemble([S.HEAD]);
      expect(headless.placements).toHaveLength(11);
      const kept = vertices(stripMesh(headless.surfaces, G.Upper));
      for (const n of [1, 2, 21, 22])
        expect(
          [...vertices(print, print.shells[n].triangles)].every((p) =>
            kept.has(p),
          ),
        ).toBe(true);
    }
  },
  60000,
);

describeWithModels('H2 damage', () => {
  let result: ICatapultCandidate;
  beforeAll(async () => {
    result = await prepareCatapultH2(asset, id);
  }, 90000);

  // Damage rules leave the intact print as it was.
  it.each([
    [
      'studio',
      '50fe459492be7a08ffb50578ae49a84f5c5767a6fdac3f97eb10422429703684',
    ],
    [
      'board',
      '262066aee263cb1fae631c493911fbf98bb3db742d03e87bc6052b2eb4c4cc86',
    ],
  ] as const)('keeps the intact %s print unchanged', (level, digest) => {
    expect(surfaceDigest(result.levels[level].stock.surfaces)).toBe(digest);
  });

  it.each(LEVELS)(
    'leaves only the hip drum on the side of a lost leg on %s',
    (level) =>
      expectDrumOnly(
        result.levels[level],
        HIP_DRUMS['catapult-cplt-h2'][level],
      ),
    60000,
  );

  it.each(LEVELS)(
    'closes both walls and leaves nothing past them without either side torso on %s',
    (level) => {
      const data = result.levels[level];
      const lost = [S.LEFT_TORSO, S.RIGHT_TORSO];
      const { surfaces, cuts } = damage(data, lost);
      expect(countOpenSeams(data.body, surfaces, cuts)).toBe(0);
      const middles = surfaces
        .filter((f) => f.group === G.Upper)
        .flatMap(({ positions: p, indices }) =>
          Array.from({ length: indices.length / 3 }, (_, t) => {
            const corners = [0, 1, 2].map((j) => 3 * indices[3 * t + j]);
            return [0, 1, 2].map(
              (k) => corners.reduce((sum, v) => sum + p[v + k], 0) / 3,
            );
          }),
        );
      for (const torso of lost) {
        const wall = data.table.sectionCuts!.find(
          (c) => c.section === torso && c.mode === SectionCutMode.CLIP_AND_CAP,
        )!;
        const [outward] = wall.plane.normal,
          at = wall.plane.point[0];
        // Inside the wall's box, which starts above the hip trim.
        const past = middles.filter(
          ([x, y, z]) =>
            outward * (x - at) > 1e-4 && inBounds(x, y, z, wall.bounds!),
        );
        expect(past).toHaveLength(0);
      }
    },
    60000,
  );

  it.each(LEVELS)(
    'takes the outer hull with a lost side torso up to a capped wall on %s',
    (level) => {
      const data = result.levels[level];
      const print = stripMesh(data.original, G.Upper);
      // Nothing below the top of the hip trim belongs to a torso.
      const trim = Math.max(print.shells[19].hi[2], print.shells[20].hi[2]);
      for (const [sign, torso] of [
        [-1, S.LEFT_TORSO],
        [1, S.RIGHT_TORSO],
      ] as const) {
        const lost = data.assemble([torso]);
        const upper = lost.surfaces.filter((f) => f.group === G.Upper);
        let reach = 0;
        for (const { positions: p } of upper)
          for (let i = 0; i < p.length; i += 3)
            if (p[i + 2] > trim) reach = Math.max(reach, sign * p[i]);
        // Outboard of the chin collars and lasers, far inboard of the arm.
        expect(reach).toBeGreaterThan(7);
        expect(reach).toBeLessThan(8);
        const cap = upper
          .filter((f) => f.material === M.Frame)
          .flatMap((f) =>
            Array.from({ length: f.indices.length / 3 }, (_, t) =>
              [0, 1, 2].map(
                (j) => sign * f.positions[3 * f.indices[3 * t + j]],
              ),
            ),
          )
          .filter((xs) => xs.every((x) => Math.abs(x - reach) < 1e-4));
        expect(cap.length).toBeGreaterThan(0);
        const bare = damage(data, [torso]);
        expect(countOpenSeams(data.body, bare.surfaces, bare.cuts)).toBe(0);
        const mesh = stripMesh(lost.surfaces, G.Upper);
        const contacts = new ShellContacts(mesh);
        for (const [collar, laser] of [
          [1, 22],
          [2, 21],
        ]) {
          const seat = witnessedShell(mesh, shellWitness(print.shells[collar]));
          const gun = witnessedShell(mesh, shellWitness(print.shells[laser]));
          expect(seat).toBeDefined();
          expect(gun).toBeDefined();
          expect(contacts.neighbors(gun!.id)).toContain(seat!.id);
        }
      }
    },
    60000,
  );
});
