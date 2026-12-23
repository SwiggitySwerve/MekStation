/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { cabLaserLayout } from '@/components/gameplay/miniatureHierarchy/cabLaserLayout';
import {
  HEEL_INSET,
  hardpointTableErrors,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { measureLevel } from '../gallery/measure';
import { seatContact } from '../gallery/seats';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { contactPoints, meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { expectListedBuild } from './listedBuild.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 40;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels.each([
  // The last number is where the bracket sits along the cab panel.
  ['araaa-ara-s-1-militiamech', 'arana-standard', 0.25],
  ['tolva-unknown', 'tolva-standard', 1.125],
] as const)(
  'keeps the three-gun bracket off %s, as full-size cab lasers overlap in it',
  async (id, model, shift) => {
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
      const fit = await measureLevel(input, level, print[level], reference);
      const { record, surfaces } = fit;
      const { table } = record;
      await expectListedBuild(
        table.chassisId,
        TONNAGE,
        print.stock.map((s) => s.id),
        fit,
      );
      const seat = table.hardpoints.find((s) => s.id === 'rt-front')!;
      expect(seat.weaponLayouts).toBeUndefined();
      expect(record.stockPlacements.map((p) => p.style)).toEqual([
        'laser.er.s2',
      ]);
      const styles = ['laser.er.s2', 'laser.er.s2', 'laser.er.s2'] as const;
      // Build the reviewed bracket on the measured cab panel.
      const [x, y, z] = seatContact(seat);
      const { scale } = seat.anchor.rest;
      const panelAt = frontFace(
        stripMesh(surfaces, seat.group),
        undefined,
        x + shift * scale,
        z,
        1,
      );
      const layout = cabLaserLayout(
        shift,
        HEEL_INSET + (panelAt.depth - y) / scale,
      );
      const bracketed = { ...seat, weaponLayouts: [layout] };
      const hardware = seatHardware(bracketed, styles, level, SIZING);
      expect(hardware.slotFrames).toHaveLength(3);
      expect(record.issues).toEqual([]);
      expect(record.sectionIssues).toEqual([]);
      expect(record.customIssues).toEqual([]);
      const panel = meshTree(hardware.supports);
      const hull = meshTree(surfaces);
      const attached = contactPoints(panel, hull);
      const bevel = layout.support.edge * scale;
      expect(attached.length).toBeGreaterThan(0);
      expect(Math.max(...attached.map((p) => p.y))).toBeLessThan(
        panel.box.max.y - bevel,
      );
      const gunWidth = gunExtents('laser.er.s2', level, SIZING).width;
      const width = (mesh: typeof hardware.supports) => {
        const { lo, hi } = groupBounds(mesh, seat.group);
        return hi[0] - lo[0];
      };
      const boundary = table.sectionCuts!.find(
        (c) => c.section === SectionId.RIGHT_TORSO,
      )!;
      for (const [i, gun] of hardware.weapons.entries()) {
        expect(width(gun)).toBeCloseTo(gunWidth, 4);
        const frame = hardware.slotFrames![i];
        expect(frame.forward).toEqual([0, 1, 0]);
        expect(frame.origin[0]).toBeGreaterThan(boundary.plane.point[0]);
        // Neighbors stand closer than one gun is wide.
        if (i)
          expect(
            frame.origin[0] - hardware.slotFrames![i - 1].origin[0],
          ).toBeLessThan(gunWidth);
      }
      reference = table.hardpoints;
      const bare = (s: typeof seat) =>
        seatHardware(s, ['ppc.s2'], level, SIZING);
      expect(surfaceDigest(bare(bracketed).weapons[0])).toBe(
        surfaceDigest(bare(seat).weapons[0]),
      );
      expect(() =>
        seatHardware(bracketed, styles.slice(1), level, SIZING),
      ).toThrow('One gun per connection point');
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
          section === SectionId.LEFT_TORSO ? 1 : 0,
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
      const withBracket = {
        ...table,
        hardpoints: table.hardpoints.map((s) => (s === seat ? bracketed : s)),
      };
      // The assembler never takes a bracket in which the guns overlap.
      expect(
        assembleCustomMount({ ...base, table: withBracket }).placements,
      ).toHaveLength(1);
      const reject = (replacement: typeof layout) =>
        hardpointTableErrors({
          ...table,
          hardpoints: table.hardpoints.map((s) =>
            s === seat ? { ...s, weaponLayouts: [replacement] } : s,
          ),
        });
      expect(reject(layout)).toEqual([]);
      const { support: _, ...unsupported } = layout;
      expect(reject(unsupported as typeof layout)).not.toEqual([]);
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
