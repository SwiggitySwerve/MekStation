/**
 * The Warhammer keeps both arm bores and the right shoulder bay.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { hangingBacks } from '../gallery/gunBacks';
import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  checkOrdinaryGuns,
  laser,
  rack,
  row,
  sections,
  trianglesOnlyIn,
} from './galleryGuns.test-support';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.setTimeout(240_000);

type Tree = ReturnType<typeof meshTree>;

// An odd number of crossings puts the sample inside the armor. Vote across
// oblique rays so an edge hit or a seam does not decide a whole face.
function crossings(node: Tree, ray: Ray, hit: Vector3): number {
  if (!ray.intersectsBox(node.box)) return 0;
  if (node.items) {
    let count = 0;
    for (const { pts } of node.items)
      if (ray.intersectTriangle(...pts, false, hit)) count++;
    return count;
  }
  return crossings(node.l!, ray, hit) + crossings(node.r!, ray, hit);
}

// Weight triangle centers by area so fine detail on a muzzle cannot hide
// a buried barrel. Identical stock meshes share a measurement on this body.
function measureExposure(body: Tree) {
  const seen = new Map<string, number>();
  const directions = [
    new Vector3(0.123, 0.211, 0.97).normalize(),
    new Vector3(-0.37, 0.61, -0.7).normalize(),
    new Vector3(0.71, -0.69, 0.14).normalize(),
  ];
  const center = new Vector3(),
    hit = new Vector3();
  return (gun: readonly IMiniatureSurface[]) => {
    const key = surfaceDigest(gun);
    const cached = seen.get(key);
    if (cached !== undefined) return cached;
    let total = 0,
      outside = 0;
    function visit(node: Tree) {
      if (!node.items) {
        visit(node.l!);
        visit(node.r!);
        return;
      }
      for (const { pts } of node.items) {
        const triangle = new Triangle(...pts);
        const area = triangle.getArea();
        total += area;
        triangle.getMidpoint(center);
        let votes = 0;
        for (const direction of directions) {
          votes +=
            crossings(body, new Ray(center, direction), hit) % 2 ? -1 : 1;
          if (Math.abs(votes) === 2) break;
        }
        if (votes > 0) outside += area;
      }
    }
    visit(meshTree(gun));
    const share = total ? outside / total : 0;
    seen.set(key, share);
    return share;
  };
}

const BODY = 'warhammer-whm-6r';
const assetId = 'warhammer-primitive';
const tonnage = 70;
const load = galleryPrintFixture(BODY);
async function measure() {
  const { body } = exactGalleryPrint(BODY).job;
  const print = await load();
  const { geometry, asset, stockId, stock } = print;
  const loadouts = stock.map((row) => row.roster.loadout);
  const input = { asset, geometry, body, stockId, loadouts, views: false };
  const studio = await measureLevel(input, MountLevel.Studio, print.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    print.board,
    studio.record.table.hardpoints,
  );
  return { stock, [MountLevel.Studio]: studio, [MountLevel.Board]: board };
}
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

for (const level of LEVELS) {
  describeWithModels('Warhammer on ' + level, () => {
    let found: Awaited<ReturnType<typeof measure>>[MountLevel];
    let verifier: ReturnType<typeof createGalleryVerifier>;
    beforeAll(async () => {
      found = (await measured())[level];
      verifier = createGalleryVerifier(
        found.surfaces,
        found.record.table,
        level,
        tonnage,
      );
    });
    it('keeps every forward gun within five degrees of straight ahead', () => {
      for (const [location, count] of sections) {
        const points = found.record.table.hardpoints.filter(
          (s) => s.location === location && s.facing === HardpointFacing.FRONT,
        );
        expect(points).toHaveLength(count);
        for (const seat of points) {
          const [x, y] = seat.anchor.rest.forward;
          const yaw = (Math.atan2(Math.abs(x), y) * 180) / Math.PI;
          expect(yaw).toBeLessThanOrEqual(5);
        }
      }
    });
    it('shows every stock gun at table size with its back supported', async () => {
      const { stock, [MountLevel.Board]: board } = await measured();
      const { table } = found.record;
      expect(stock).toHaveLength(33);
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
      expect(verifier.checkSections()).toEqual([]);
      const exposure = measureExposure(meshTree(found.surfaces));
      const buried: string[] = [];
      let placed = 0;
      let measuredGuns = 0;
      for (const {
        id: variant,
        roster: { loadout },
      } of stock) {
        const fit = assembleCustomMount(
          {
            assetId,
            table,
            level,
            bodySurfaces: [],
            tonnage,
            loadout,
          },
          (seat, styles, at, sizing) => {
            const hardware = seatHardware(seat, styles, at, sizing);
            for (const gun of hardware.weapons) {
              measuredGuns++;
              const share = exposure(gun);
              // The recessed shoulder launchers expose about 45% at minimum.
              if (share < 0.4)
                buried.push(
                  variant + ' ' + seat.id + ' ' + Math.round(share * 100) + '%',
                );
            }
            return hardware;
          },
        );
        placed += fit.placements.length;
        expect([variant, fit.leftOff]).toEqual([variant, []]);
        if (level === MountLevel.Studio)
          expect(
            weaponSizeFailures({
              variant,
              table,
              boardTable: board.record.table,
              tonnage,
              loadout,
            }),
          ).toEqual([]);
      }
      expect(placed).toBe(233);
      expect(measuredGuns).toBe(placed);
      expect(buried).toEqual([]);
    });
    it('clears ordinary guns and mixed launcher banks on either side', () =>
      checkOrdinaryGuns(verifier));
    it('keeps all 47 guns on their armor and the head gun below the window', () => {
      const {
        surfaces: body,
        record: { table },
      } = found;
      const full = sections.flatMap(([loc, n]) =>
        row(loc, Array(n).fill(laser)),
      );
      const visor = meshTree(
        body.filter((s) => s.material === MechPartMaterial.Eye),
      );
      const without = (s: S) =>
        segmentBodySurfaces(
          body,
          sectionSubtree(s, table.configuration),
          table.sectionCuts,
        ).surfaces;
      // Subtract the next cut down each limb so contact with the wrong
      // half of an arm or with a foot cannot hold a gun up.
      const armor = new Map<S, ReturnType<typeof meshTree>>();
      for (const [upper, lower] of [
        [S.LEFT_UPPER_ARM, S.LEFT_FOREARM],
        [S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM],
      ] as const) {
        const upperOnly = without(lower);
        armor.set(lower, meshTree(trianglesOnlyIn(body, upperOnly)));
        armor.set(upper, meshTree(trianglesOnlyIn(upperOnly, without(upper))));
      }
      for (const [shin, foot] of [
        [S.LEFT_SHIN, S.LEFT_FOOT],
        [S.RIGHT_SHIN, S.RIGHT_FOOT],
      ] as const) {
        armor.set(
          shin,
          meshTree(trianglesOnlyIn(without(foot), without(shin))),
        );
      }
      const torso = meshTree(
        segmentBodySurfaces(
          body,
          [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM].flatMap((s) =>
            sectionSubtree(s, table.configuration),
          ),
          table.sectionCuts,
        ).surfaces,
      );
      const { placements } = assembleCustomMount(
        { assetId, level, tonnage, table, bodySurfaces: [], loadout: full },
        (seat, styles, at, sizing) => {
          const hardware = seatHardware(seat, styles, at, sizing);
          expect(styles).toEqual(['laser.s2']);
          const gun = hardware.weapons[0];
          if (seat.location === L.HEAD)
            expect(meshTree(gun).box.max.z).toBeLessThan(visor.box.min.z);
          const part = meshTree([...gun, ...hardware.supports]);
          const backing = armor.get(seat.section) ?? torso;
          const held = crosses(part, backing);
          // The side brackets and roof saddles should meet a patch of
          // armor with breadth along and across the gun.
          if (seat.extraPoint?.side)
            for (const support of hardware.supports) {
              const contacts = contactPoints(meshTree([support]), backing);
              const span = (axis: 'x' | 'y' | 'z') => {
                const values = contacts.map((p) => p[axis]);
                return Math.max(...values) - Math.min(...values);
              };
              expect(span('y')).toBeGreaterThan(1);
              expect(
                span(seat.extraPoint.side === 'bottom' ? 'x' : 'z'),
              ).toBeGreaterThan(0.6);
            }
          expect([seat.id, held]).toEqual([seat.id, true]);
          return hardware;
        },
      );
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      expect(verifier.checkLoadout(full)).toEqual([]);
      if (level === MountLevel.Studio)
        expect(
          weaponSizeFailures({
            variant: '47 lasers',
            table,
            tonnage,
            loadout: full,
          }),
        ).toEqual([]);
      const banks = [
        full,
        ...[rack, 'LRM 15'].map((name) =>
          sections.flatMap(([loc, count]) =>
            count < 8
              ? []
              : row(
                  loc,
                  count === 8 && name === 'LRM 15'
                    ? [name, name, 'LRM 10']
                    : Array(4).fill(name),
                ),
          ),
        ),
      ];
      for (const bank of banks.slice(1))
        expect(verifier.checkLoadout(bank)).toEqual([]);

      expect(
        hangingBacks(table, banks, { body, level, tonnage }).flat(),
      ).toEqual([]);
    });
  });
}
