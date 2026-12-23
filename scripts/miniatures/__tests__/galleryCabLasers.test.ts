/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { hardpointTableErrors } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { measureLevel } from '../gallery/measure';
import { contactPoints, crosses, meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 40;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels.each([
  ['araaa-ara-s-1-militiamech', 'arana-standard'],
  ['tolva-unknown', 'tolva-standard'],
] as const)(
  'supports three enlarged cab lasers on %s without moving single replacements',
  async (id, model) => {
    const { job } = exactGalleryPrint(id, model);
    const print = await galleryPrintFixture(
      id,
      MechConfiguration.QUAD,
      model,
    )();
    const input = {
      ...job,
      geometry: print.geometry,
      stockId: print.stockId,
      loadouts: print.stock.map(({ roster }) => roster.loadout),
      views: false,
    };
    const loadout = input.loadouts[job.body.variantIds.indexOf(print.stockId)];
    let reference;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { record, surfaces } = await measureLevel(
        input,
        level,
        print[level],
        reference,
      );
      const { table } = record;
      const seat = table.hardpoints.find((s) => s.id === 'rt-front')!;
      const plain = { ...seat, weaponLayouts: undefined };
      const styles = record.stockPlacements.map((p) => p.style);
      expect(styles).toEqual(['laser.er.s2', 'laser.er.s2', 'laser.er.s2']);
      const hardware = seatHardware(seat, styles, level, SIZING);
      expect(hardware.slotFrames).toHaveLength(3);
      expect(record.issues).toEqual([]);
      expect(record.sectionIssues).toEqual([]);
      expect(record.customIssues).toEqual([]);
      const panel = meshTree(hardware.supports);
      const hull = meshTree(surfaces);
      const attached = contactPoints(panel, hull);
      const bevel =
        seat.weaponLayouts![0].support!.edge * seat.anchor.rest.scale;
      expect(attached.length).toBeGreaterThan(0);
      expect(Math.max(...attached.map((p) => p.y))).toBeLessThan(
        panel.box.max.y - bevel,
      );
      const old = seatHardware(plain, styles, level, SIZING);
      const width = (mesh: typeof hardware.supports) => {
        const { lo, hi } = groupBounds(mesh, seat.group);
        return hi[0] - lo[0];
      };
      const boundary = table.sectionCuts!.find(
        (c) => c.section === SectionId.RIGHT_TORSO,
      )!;
      for (const [i, gun] of hardware.weapons.entries()) {
        const tree = meshTree(gun);
        expect(width(gun) / width(old.weapons[i])).toBeCloseTo(1.25, 4);
        expect(crosses(tree, panel)).toBe(true);
        expect(crosses(tree, hull)).toBe(false);
        const frame = hardware.slotFrames![i];
        expect(frame.forward).toEqual([0, 1, 0]);
        expect(frame.origin[0]).toBeGreaterThan(boundary.plane.point[0]);
        if (i)
          expect(crosses(tree, meshTree(hardware.weapons[i - 1]))).toBe(false);
      }
      if (reference) {
        const prior = reference.find((s) => s.id === seat.id)!;
        expect(hardware.slotFrames!.map((f) => f.origin[0])).toEqual(
          seatHardware(
            prior,
            styles,
            MountLevel.Studio,
            SIZING,
          ).slotFrames!.map((f) => f.origin[0]),
        );
      }
      reference = table.hardpoints;
      const bare = (s: typeof seat) =>
        seatHardware(s, ['ppc.s2'], level, SIZING);
      expect(surfaceDigest(bare(seat).weapons[0])).toBe(
        surfaceDigest(bare(plain).weapons[0]),
      );
      expect(
        seatHardware(seat, styles.slice(1), level, SIZING).slotFrames,
      ).toBeUndefined();
      const base = {
        tonnage: TONNAGE,
        table,
        level,
        loadout,
        bodySurfaces: surfaces,
        assetId: model,
      };
      for (const section of [SectionId.LEFT_TORSO, SectionId.RIGHT_TORSO]) {
        const omittedSections = sectionSubtree(section, table.configuration);
        const result = assembleCustomMount({ ...base, omittedSections });
        expect(result.placements).toHaveLength(
          section === SectionId.LEFT_TORSO ? 3 : 0,
        );
        if (section === SectionId.RIGHT_TORSO) {
          expect(surfaceDigest(result.surfaces)).toBe(
            surfaceDigest(
              assembleCustomMount({ ...base, omittedSections, loadout: [] })
                .surfaces,
            ),
          );
        }
      }
      const layout = seat.weaponLayouts![0];
      const reject = (replacement: typeof layout) =>
        hardpointTableErrors({
          ...table,
          hardpoints: table.hardpoints.map((s) =>
            s === seat ? { ...s, weaponLayouts: [replacement] } : s,
          ),
        });
      expect(reject(layout)).toEqual([]);
      expect(reject({ ...layout, support: undefined })).not.toEqual([]);
      expect(
        reject({
          ...layout,
          slots: layout.slots.map((s, i) =>
            i ? s : { ...s, frame: { ...s.frame, scale: 1 } },
          ),
        }),
      ).not.toEqual([]);
    }
  },
  240000,
);
