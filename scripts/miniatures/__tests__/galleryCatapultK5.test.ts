/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Ray, Vector3 } from 'three';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ICatapultCandidate } from '../gallery/catapultCarrier';

import { barrelFaces, firstHit } from '../gallery/barrelAxis';
import { prepareCatapultK5 } from '../gallery/catapultK5';
import { detailComparison } from '../gallery/registration';
import { stripMesh } from '../gallery/stripMesh';
import { checkedGalleryUnit } from '../mounts/hardpoints';
import {
  expectDrumOnly,
  HIP_DRUMS,
  expectSizedGuns,
  expectTorsoShells,
  seatCorners,
  expectWholeHipTops,
  vertices,
} from './catapult.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'catapult-cplt-k5';
const asset = stockModel(id)!;
/** The mech's tonnage sets every gun's size. */
const { tonnage: TONNAGE } = checkedGalleryUnit(id, C.BIPED);
const SIZING = { tonnage: TONNAGE };

it('requires the exact K5 source and stock design at both detail levels', async () => {
  await expect(prepareCatapultK5(asset, 'different-design')).rejects.toThrow(
    /identity/i,
  );
  for (const level of LEVELS)
    await expect(
      prepareCatapultK5(
        { ...asset, [level]: { ...asset[level], sha256: '0'.repeat(64) } },
        id,
      ),
    ).rejects.toThrow(/identity/i);
});

describeWithModels('K5 artist carrier', () => {
  let result: ICatapultCandidate;
  beforeAll(async () => {
    result = await prepareCatapultK5(asset, id);
  }, 90000);

  it('separates the native inserts and keeps both independently angled pulse lenses on CT', () => {
    expect(result).toMatchObject({ modelId: id, stockId: id, approved: false });
    const comparison = detailComparison(
      result.levels.studio.table.hardpoints,
      result.levels.board.table.hardpoints,
    );
    expect(comparison).toHaveLength(4);
    expect(comparison.filter((p) => p.issue)).toEqual([]);
    for (const level of LEVELS) {
      const { stock, empty, body, pieces, stockIssues, sectionIssues } =
        result.levels[level];
      expect(stockIssues).toEqual([]);
      expect(sectionIssues).toEqual([]);
      expect(empty.placements).toEqual([]);
      expect(surfaceDigest(empty.surfaces)).toBe(surfaceDigest(body));
      expect(pieces).toHaveLength(4);
      expect(
        stock.placements.map((p) => [p.hardpointId, p.instanceId]),
      ).toEqual([
        ['left-pod', 'mount:Left Arm:mrm-30:0'],
        ['right-pod', 'mount:Right Arm:mrm-30:0'],
        ['left-chin', 'mount:Center Torso:medium-pulse-laser:0'],
        ['right-chin', 'mount:Center Torso:medium-pulse-laser:1'],
      ]);
      expectTorsoShells(result.levels[level], level, [18, 19, 30, 31], TONNAGE);
      for (const { seat } of pieces.filter((p) => p.style === 'pulse.s2')) {
        expect(seat.section).toBe(S.CENTER_TORSO);
        expect(seat.anchor.rest.forward[2]).toBeCloseTo(-0.08641, 4);
        expect(seat.barrelFit!.front - HEEL_INSET).toBeCloseTo(0.3, 2);
      }
    }
  });

  it.each(LEVELS)(
    'checks the thirty real openings in each retained pod frame on %s',
    (level) => {
      const { pieces, hardware } = result.levels[level];
      const launchers = pieces.filter((p) => p.style === 'missile.mrm.s3.r30');
      expect(launchers).toHaveLength(2);
      for (const { seat, style } of launchers) {
        expect(seat.emptyCover?.retainDoor).toBe(true);
        const fit = seat.podFace!;
        expect(fit.width).toBeCloseTo(8, 1);
        expect(fit.height).toBeCloseTo(9.6, 1);
        expect(fit.front - HEEL_INSET).toBeCloseTo(0.7, 2);
        expect(seat.anchor.rest.forward[2]).toBeCloseTo(0.00066, 4);
        const { mouths } = hardware(seat, [style], level, SIZING);
        expect(mouths).toHaveLength(30);
        // The insert is scaled about its seat until its tubes are the
        // table size, so its face, cells and depth all scale alike.
        const radius = gunFactors(style, SIZING).mouth! / 2;
        const insert = stripMesh(
          pieces.find((p) => p.seat === seat)!.surfaces,
          G.Upper,
        );
        const print = stripMesh(result.levels[level].original, G.Upper);
        const wide = (mesh: typeof print, shell: number) => {
          const x = seatCorners(mesh, mesh.shells[shell], seat).map(
            (p) => p[0],
          );
          return Math.max(...x) - Math.min(...x);
        };
        expect(insert.shells).toHaveLength(1);
        const scale =
          wide(insert, 0) / wide(print, seat.id === 'left-pod' ? 30 : 31);
        const local = invertFrame(seat.anchor.rest);
        const cells = mouths!.map((m) => {
          const [x, y, z] = applyFrame(local, m.origin);
          expect(y).toBeCloseTo(fit.front * scale, 5);
          m.direction.forEach((v, i) =>
            expect(v).toBeCloseTo(seat.anchor.rest.forward[i], 9),
          );
          return [
            Math.floor((x / (fit.width * scale) + 0.5) * 5),
            Math.floor((z / (fit.height * scale) + 0.5) * 6),
          ].join('/');
        });
        expect(new Set(cells).size).toBe(30);
        const mean = mouths!.reduce((sum, m) => sum + m.radius, 0) / 30;
        expect(mean).toBeCloseTo(radius, 3);
      }
    },
  );

  it.each(LEVELS)(
    'fits all 20 replacement tubes flush to each original pod and removes only the damaged side on %s',
    (level) => {
      const { pieces, table, body, empty, hardware } = result.levels[level];
      expect(empty.emptyCovers).toEqual([]);
      const loadout = [L.LEFT_ARM, L.RIGHT_ARM].map((location) => ({
        location,
        name: 'LRM 20',
        equipmentId: 'LRM 20',
        instanceId: 'lrm-' + location,
        isRearMounted: false,
      }));
      const input = {
        tonnage: TONNAGE,
        table,
        level,
        bodySurfaces: body,
        assetId: id,
        loadout,
      };
      const swapped = assembleCustomMount(input, hardware);
      expect(swapped.placements.map((p) => p.style)).toEqual([
        'missile.lrm.s3.r20',
        'missile.lrm.s3.r20',
      ]);
      for (const { seat, style } of pieces) {
        if (style !== 'missile.mrm.s3.r30') continue;
        const { weapons } = hardware(
          seat,
          ['missile.lrm.s3.r20'],
          level,
          SIZING,
        );
        const mesh = stripMesh(weapons.flat(), G.Upper);
        const faces = mesh.shells.flatMap((s) =>
          barrelFaces(mesh, { kind: 'shell', shell: s.id }, 1),
        );
        const frame = seat.anchor.rest;
        const inward = new Vector3(...frame.forward).negate();
        const depth = (x: number, z: number) =>
          firstHit(
            new Ray(new Vector3(...applyFrame(frame, [x, 1.5, z])), inward),
            faces,
          );
        // An undersized box misses the outer probes. A flat closed plate
        // or one large recess fails the alternating lip and well probes.
        for (const z of [-3.7, -1.85, 0, 1.85, 3.7]) {
          expect(depth(0, z)).toBeCloseTo(1.5 - seat.podFace!.front, 3);
          for (const x of [-3, -1, 1, 3]) {
            const floor = depth(x, z);
            expect(floor).toBeGreaterThan(0.9);
            expect(floor).toBeLessThan(1.5 - HEEL_INSET);
          }
        }
        const omittedSections = [seat.section];
        const lost = assembleCustomMount(
          { ...input, omittedSections },
          hardware,
        );
        const kept = loadout.filter((m) => m.location !== seat.location);
        expect(lost.placements.map((p) => p.instanceId)).toEqual([
          kept[0].instanceId,
        ]);
        expect(lost.emptyCovers).toEqual([]);
        expect(surfaceDigest(lost.surfaces)).toBe(
          surfaceDigest(
            assembleCustomMount(
              { ...input, omittedSections, loadout: kept },
              hardware,
            ).surfaces,
          ),
        );
      }
    },
  );

  it.each(LEVELS)(
    'keeps the hip tops whole when a side torso or an arm is lost on %s',
    // The second left top stands on the thigh casting, so it goes with it.
    (level) =>
      expectWholeHipTops(result.levels[level], level, TONNAGE, 3, {
        [S.LEFT_THIGH]: 1,
      }),
    240000,
  );

  it.each(LEVELS)(
    'leaves only the hip drum on the side of a lost leg on %s',
    (level) =>
      expectDrumOnly(
        result.levels[level],
        HIP_DRUMS['catapult-cplt-k5'][level],
      ),
    60000,
  );

  it.each(LEVELS)(
    'preserves both complete chin collars and lenses on head loss on %s',
    (level) => {
      const { original, assemble } = result.levels[level];
      const print = stripMesh(original, G.Upper),
        lost = assemble([S.HEAD]);
      const lenses = expectSizedGuns(
        result.levels[level],
        level,
        [18, 19, 30, 31],
        TONNAGE,
      );
      expect(lost.placements).toHaveLength(4);
      const remaining = vertices(stripMesh(lost.surfaces, G.Upper));
      for (const n of [1, 2, 18, 19])
        expect(
          [
            ...(lenses.get(n)?.points ??
              vertices(print, print.shells[n].triangles)),
          ].filter((v) => !remaining.has(v)),
        ).toHaveLength(0);
    },
  );

  it.each(LEVELS)(
    'leaves no hinge, door, pivot, housing or rack fragments after arm or torso loss on %s',
    (level) => {
      const { original, assemble } = result.levels[level];
      const print = stripMesh(original, G.Upper);
      const guns = expectSizedGuns(
        result.levels[level],
        level,
        [18, 19, 30, 31],
        TONNAGE,
      );
      const left = [9, 10, 11, 28, 30],
        right = [12, 13, 14, 29, 31];
      for (const [arm, torso, removed, kept] of [
        [S.LEFT_UPPER_ARM, S.LEFT_TORSO, left, right],
        [S.RIGHT_UPPER_ARM, S.RIGHT_TORSO, right, left],
      ] as const) {
        for (const section of [arm, torso]) {
          const lost = assemble([section]);
          expect(lost.placements).toHaveLength(3);
          expect(lost.placements.some((p) => p.section === arm)).toBe(false);
          const remaining = vertices(stripMesh(lost.surfaces, G.Upper));
          for (const n of [...removed, ...kept, 1, 2, 18, 19]) {
            // A gun shell stands there at its table size.
            const points = new Set(
              guns.get(n)?.points ?? vertices(print, print.shells[n].triangles),
            );
            expect([...points].filter((v) => remaining.has(v))).toHaveLength(
              removed.includes(n) ? 0 : points.size,
            );
          }
        }
      }
    },
  );
});
