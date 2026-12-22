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
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICatapultCandidate } from '../gallery/catapultCarrier';

import { prepareCatapultH2 } from '../gallery/catapultH2';
import { detailComparison } from '../gallery/registration';
import { readGalleryRoster } from '../gallery/rosters';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { expectDrumOnly, HIP_DRUMS, vertices } from './catapult.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'catapult-cplt-h2';
const asset = stockModel(id)!;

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
      const absent = (surfaces: typeof original) => {
        const current = stripMesh(surfaces, G.Upper);
        const missing = print.shells
          .filter((s) => !witnessedShell(current, shellWitness(s)))
          .map((s) => s.id);
        expect(current.shells.length + missing.length).toBe(
          print.shells.length,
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
      for (const [section, count, lost] of [
        [S.LEFT_UPPER_ARM, 9, leftArm],
        [S.RIGHT_UPPER_ARM, 8, rightArm],
        [S.LEFT_TORSO, 7, [...leftArm, 4, 5, 9, ...leftRacks]],
        [S.RIGHT_TORSO, 6, [...rightArm, 6, 7, 8, ...rightRacks]],
      ] as const) {
        const damage = assemble([section]);
        expect(damage.placements).toHaveLength(count);
        expect(absent(damage.surfaces)).toEqual(
          [...lost].sort((a, b) => a - b),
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
});
