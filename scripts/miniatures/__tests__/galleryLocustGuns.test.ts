/**
 * Locust pod, chin and flank mounts on the stripped gallery print.
 * @spec docs/miniature-weapon-mounts.md
 */
import { Box3, Vector3 } from 'three';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  inBounds,
  signedDist,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { planeFrame } from '@/components/gameplay/miniatureHierarchy/planarClip';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { contactPoints, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'locust-lct-1v';
const load = galleryPrintFixture(reference);
const sections = [
  [L.HEAD, 1],
  [L.CENTER_TORSO, 2],
  [L.LEFT_LEG, 2],
  [L.RIGHT_LEG, 2],
  [L.LEFT_ARM, 8],
  [L.RIGHT_ARM, 8],
  [L.LEFT_TORSO, 12],
  [L.RIGHT_TORSO, 12],
] as const;
const laser = 'Medium Laser';
function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: location + '-' + i,
    location,
    name,
    equipmentId: name,
    isRearMounted: false,
  }));
}
const battery = sections.flatMap(([location, slots]) =>
  row(location, Array(slots).fill(laser)),
);

async function measure() {
  const { body } = exactGalleryPrint(reference).job;
  const print = await load();
  const { asset, geometry, stockId, stock } = print;
  const input = {
    asset,
    geometry,
    body,
    stockId,
    loadouts: stock.map((s) => s.roster.loadout),
    views: false,
  };
  const studio = await measureLevel(input, MountLevel.Studio, print.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    print.board,
    studio.record.table.hardpoints,
  );
  return { stock, studio, board, tonnage: body.tonnage };
}
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

itWithModels(
  'fits all 101 stock weapons and preserves table sizes on both meshes',
  async () => {
    const { stock, studio, board, tonnage } = await measured();
    expect(stock).toHaveLength(28);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(101);
    for (const found of [studio, board]) {
      expect(found.record.issues).toEqual([]);
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
      expect(found.record.registrationIssues).toEqual([]);
    }
    for (const { variant, loadout } of [
      ...stock.map(({ id, roster }) => ({
        variant: id,
        loadout: roster.loadout,
      })),
      { variant: 'locust-battery', loadout: battery },
    ]) {
      expect(
        weaponSizeFailures({
          variant,
          loadout,
          tonnage,
          table: studio.record.table,
          boardTable: board.record.table,
        }),
      ).toEqual([]);
    }
  },
  240000,
);

for (const level of LEVELS) {
  itWithModels(
    'anchors all 47 lasers to their own armor on ' + level,
    async () => {
      const {
        stock,
        tonnage,
        [level]: {
          surfaces,
          record: { table },
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      expect(verifier.checkLoadout(battery)).toEqual([]);
      expect(verifier.checkSections()).toEqual([]);
      // The chin follows the printed barrel's downward slope. Measure yaw
      // in the horizontal plane, including the later forward points.
      for (const seat of table.hardpoints) {
        if (
          seat.anchor.kind !== 'seat' ||
          seat.facing !== HardpointFacing.FRONT
        )
          continue;
        const [x, y] = seat.anchor.rest.forward;
        expect(Math.atan2(Math.abs(x), y)).toBeLessThanOrEqual(Math.PI / 36);
      }
      const upper = meshTree(surfaces.filter((s) => s.group === G.Upper));
      const lower = meshTree(surfaces.filter((s) => s.group === G.Lower));
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(visor.has).toBe(true);
      // Use the actual cuts. A pod must touch its arm, a shin gun must
      // stay above the foot cut, and the upper chin must reach below the head.
      const cuts = table.sectionCuts!.map(({ section, plane, bounds }) => ({
        section,
        bounds,
        frame: planeFrame(plane.point, plane.normal),
      }));
      function checkContacts(loadout: readonly IMiniatureMount[]) {
        return assembleCustomMount(
          {
            assetId: table.chassisId,
            bodySurfaces: [],
            table,
            level,
            tonnage,
            loadout,
          },
          (seat, styles, at, sizing) => {
            const hardware = seatHardware(seat, styles, at, sizing);
            const gun = hardware.weapons[0];
            const { section, location } = seat;
            if (location === L.HEAD)
              expect(groupBounds(gun, G.Upper).lo[2]).toBeGreaterThan(
                visor.hi[2],
              );
            const bracket = seat.saddle || seat.extraPoint?.side;
            const part = meshTree(bracket ? hardware.supports : gun);
            const contacts = contactPoints(
              part,
              seat.group === G.Upper ? upper : lower,
            );
            const tree = sectionSubtree(section, table.configuration);
            const own = contacts.filter(({ x, y, z }) => {
              const removed = cuts.filter(
                (c) =>
                  tree.includes(c.section) &&
                  (!c.bounds || inBounds(x, y, z, c.bounds)) &&
                  signedDist(x, y, z, c.frame) > 0,
              );
              return section === S.CENTER_TORSO
                ? removed.length === 0
                : removed.length === 1 && removed[0].section === section;
            });
            expect([seat.id, own.length > 0]).toEqual([seat.id, true]);
            if (bracket) {
              // Even the 5T's narrow array has a half-unit foot. Require
              // contact across it and along most of the bracket, so that
              // resting only on the pod's beveled front edge fails.
              const span = new Box3().setFromPoints(own).getSize(new Vector3());
              expect(Math.max(span.x, span.z)).toBeGreaterThan(0.4);
              expect(span.y).toBeGreaterThan(
                part.box.getSize(new Vector3()).y * 0.7,
              );
            }
            return hardware;
          },
        );
      }
      for (const { roster, status } of stock) {
        const fitted = checkContacts(roster.loadout);
        expect(fitted.leftOff).toEqual([]);
        expect(fitted.placements).toHaveLength(status.weapons.length);
      }
      for (const [location, slots] of sections) {
        if (slots < 8) continue;
        checkContacts(row(location, Array(4).fill('SRM 4')));
        checkContacts(
          row(location, [
            'LRM 15',
            'LRM 15',
            slots === 8 ? 'LRM 10' : 'LRM 15',
          ]),
        );
      }
      const { placements } = checkContacts(battery);
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      const torso = segmentBodySurfaces(
        surfaces,
        [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM],
        table.sectionCuts,
      );
      const flanks = battery.filter(
        (m) => m.location === L.LEFT_TORSO || m.location === L.RIGHT_TORSO,
      );
      expect(
        createGalleryVerifier(
          torso.surfaces,
          table,
          level,
          tonnage,
        ).checkLoadout(flanks),
      ).toEqual([]);
    },
    240000,
  );
  itWithModels(
    'clears ordinary guns and launcher banks on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          surfaces,
          record: { table },
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      for (const [location, slots] of sections) {
        const check = (names: string[]) =>
          expect([
            location,
            names,
            verifier.checkLoadout(row(location, names)),
          ]).toEqual([location, names, []]);
        for (const [name, cost] of [
          [laser, 1],
          ['Machine Gun', 1],
          ['SRM 2', 1],
          ['SRM 4', 1],
          ['SRM 6', 2],
          ['LRM 5', 1],
          ['LRM 10', 2],
          ['LRM 15', 3],
          ['Large Laser', 2],
          ['PPC', 3],
          ['AC/5', 4],
        ] as const)
          for (let n = 1; n <= Math.min(4, Math.floor(slots / cost)); n++)
            check(Array(n).fill(name));
        if (slots < 8) continue;
        for (const mix of [
          ['SRM 2', 'SRM 2', 'LRM 15'],
          ['LRM 15', 'LRM 15', 'LRM 10'],
          [laser, 'SRM 4', 'Machine Gun'],
          ['SRM 6', 'Large Laser', 'LRM 5', laser],
          ['PPC', 'AC/5', laser],
        ]) {
          check(mix);
          check([...mix].reverse());
        }
      }
    },
    240000,
  );
}
