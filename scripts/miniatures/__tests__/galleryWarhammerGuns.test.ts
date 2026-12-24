/**
 * The Warhammer keeps both arm bores and the right shoulder bay.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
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
      let placed = 0;
      for (const {
        id: variant,
        roster: { loadout },
      } of stock) {
        const fit = assembleCustomMount({
          assetId,
          table,
          level,
          bodySurfaces: [],
          tonnage,
          loadout,
        });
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
