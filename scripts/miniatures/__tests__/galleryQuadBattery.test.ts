/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry, CylinderGeometry } from 'three';

import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { ChassisSource } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitBarrels, matchesBarrel } from '../gallery/barrels';
import { pairedQuadBattery } from '../gallery/quadBattery';
import { fitGallerySeats } from '../gallery/seats';
import { addSocketSeats } from '../gallery/sockets';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { rotaryCluster } from '../gallery/stripRotary';
import { countOpenSeams } from '../gallery/verifySeams';
import { galleryPrintFixture } from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 65;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'ursa-ura-2a';
const print = galleryPrintFixture(id, C.QUAD);

it('requires a complete rotary assembly with four aligned bands and five separate muzzle plugs', () => {
  const armor = new BoxGeometry(3, 1, 3).translate(5, -0.6, 9);
  const plate = new BoxGeometry(1.25, 0.6, 1.25).translate(5, -0.3, 9);
  const band = (y: number, x = 5) =>
    new CylinderGeometry(0.6, 0.6, 0.2, 20, 1, true).translate(x, y, 9);
  const links = [band(0.4), band(1.2), band(2), band(4.6)];
  const shafts = Array.from({ length: 5 }, (_, i) => {
    const angle = (2 * i * Math.PI) / 5;
    const x = 5 + 0.41 * Math.sin(angle),
      z = 9 + 0.41 * Math.cos(angle);
    return [
      new CylinderGeometry(0.21, 0.21, 5.25, 24).translate(x, 2.375, z),
      new CylinderGeometry(0.224, 0.224, 0.06, 24).translate(x, 4.93, z),
    ];
  }).flat();
  const detect = (parts: typeof links) => {
    const surfaces = [armor, plate, ...parts].map((g) => ({
      material: M.Armor,
      group: G.Lower,
      positions: Float32Array.from(g.getAttribute('position').array),
      normals: Float32Array.from(g.getAttribute('normal').array),
      indices: Uint32Array.from(g.getIndex()!.array),
    }));
    return rotaryCluster(stripMesh(surfaces, G.Lower), L.RIGHT_TORSO, 7);
  };
  const good = detect([...links, ...shafts]);
  expect(good?.parts).toHaveLength(14);
  expect(good?.root.axis?.reach).toBeCloseTo(5, 4);
  expect(good?.root.axis?.width).toBeCloseTo(1.2, 4);
  expect(detect([...links.slice(1), ...shafts])).toBeUndefined();
  expect(detect([...links, ...shafts.slice(0, -1)])).toBeUndefined();
  expect(
    detect([band(0.4, 5.012), ...links.slice(1), ...shafts]),
  ).toBeUndefined();
});

itWithModels(
  'separates each sloped pulse pair, PPC and rotary group from the two Ursa housings',
  async () => {
    const { score, board, studio } = await print();
    expect(score).toMatchObject({ requested: 6, paired: 6, issues: 0 });
    for (const level of [studio, board]) {
      const { strip, paired } = level;
      expect(strip.removals).toHaveLength(6);
      expect(strip.removals.every((r) => r.kind === 'shell' && r.axis)).toBe(
        true,
      );
      const bare = stripMesh(strip.surfaces, G.Lower);
      for (const [location, tip, reach, angle] of [
        [L.LEFT_TORSO, -6.682, 12.421, -0.087],
        [L.RIGHT_TORSO, 6.115, 6.545, -0.174],
      ] as const) {
        const guns = paired.filter((r) => r.location === location);
        expect(guns).toHaveLength(3);
        const [main, top, bottom] = guns.map((r) => r.axis!);
        expect(main.frame.origin[0]).toBeCloseTo(tip, 2);
        expect(main.reach).toBeCloseTo(reach, 2);
        expect(top.frame.origin[2]).toBeCloseTo(28.758, 2);
        expect(bottom.frame.origin[2]).toBeCloseTo(25.573, 2);
        for (const bore of [top, bottom]) {
          expect(bore.frame.forward[0]).toBeCloseTo(angle, 2);
          expect(bore.reach).toBeCloseTo(4.718, 2);
        }
        for (const bore of [main, top, bottom]) {
          const [x, y, z] = applyFrame(bore.frame, [0, -bore.reach, 0]);
          expect(frontFace(bare, undefined, x, z, 1).depth).toBeCloseTo(y, 2);
        }
      }
      // These are the two flanges of the PPC shroud, not two more guns.
      expect(frontFace(bare, undefined, -5.17, 32.39, 1).depth).toBeGreaterThan(
        6,
      );
      expect(frontFace(bare, undefined, -8.07, 33.05, 1).depth).toBeGreaterThan(
        6,
      );
    }
  },
  60000,
);

itWithModels(
  'keeps the rear fin on the leg and all six stock and custom weapons on their own Ursa sockets',
  async () => {
    const p = await print();
    const stock = p.stock.find((s) => s.id === id)!.roster.loadout;
    const { geometry } = p;
    let reference: ISeatHardpoint[] = [];
    for (const level of ['studio', 'board'] as const) {
      const { strip, paired, cutPlan } = p[level];
      expect(cutPlan).toBeDefined();
      const body = strip.surfaces;
      const cuts = cutPlan!.refined;
      const seats = fitGallerySeats(
        body,
        geometry,
        cuts,
        strip.removals,
        reference,
      );
      const hardpoints = fitBarrels(
        paired,
        addSocketSeats(body, geometry, cuts, paired, seats, reference),
      );
      if (reference.length)
        expect(hardpoints.map((s) => s.id)).toEqual(reference.map((s) => s.id));
      reference = hardpoints;
      const table = {
        version: 1 as const,
        source: ChassisSource.GALLERY_CANDIDATE,
        chassisId: id,
        configuration: geometry.configuration,
        rigid: true as const,
        sections: geometry.sections,
        joints: [],
        hardpoints,
        sectionCuts: cuts,
      };
      const base = {
        tonnage: TONNAGE,
        assetId: id,
        bodySurfaces: body,
        level,
        table,
      };
      const intact = assembleCustomMount({ ...base, loadout: stock });
      expect(new Set(intact.placements.map((s) => s.hardpointId)).size).toBe(6);
      const before = stripMesh(body, G.Lower);
      const fin = before.shells.find(
        (s) => s.lo[0] > 7 && s.lo[1] < -18 && s.hi[2] > 35,
      )!;
      expect(fin).toBeDefined();
      for (const [location, section] of [
        [L.LEFT_TORSO, S.LEFT_TORSO],
        [L.RIGHT_TORSO, S.RIGHT_TORSO],
      ] as const) {
        const bores = paired.filter((r) => r.location === location);
        const mounts = intact.placements.filter((s) => s.section === section);
        expect(mounts).toHaveLength(3);
        for (const [i, mount] of mounts.entries()) {
          const seat = hardpoints.find((s) => s.id === mount.hardpointId)!;
          expect(matchesBarrel(seat, bores[i].axis!)).toBe(true);
        }
        const changed = assembleCustomMount({
          ...base,
          loadout: [
            {
              ...stock[0],
              location,
              name: 'Medium Laser',
              equipmentId: 'medium-laser',
            },
          ],
        });
        expect(changed.placements.map((p) => p.hardpointId)).toEqual([
          mounts[0].hardpointId,
        ]);
        const damaged = assembleCustomMount({
          ...base,
          loadout: stock,
          omittedSections: [section],
        });
        expect(damaged.placements).toEqual(
          intact.placements.filter((s) => s.section !== section),
        );
        const after = segmentBodySurfaces(body, [section], cuts).surfaces;
        expect(
          countOpenSeams(
            body,
            after,
            cuts.filter((c) => c.section === section),
          ),
        ).toBe(0);
        const mesh = stripMesh(after, G.Lower);
        expect(
          mesh.shells.some(
            (s) =>
              s.lo[0] === fin.lo[0] &&
              s.hi[2] === fin.hi[2] &&
              s.triangles.length === fin.triangles.length,
          ),
        ).toBe(true);
        for (const gun of paired) {
          const [x, y, z] = gun.center;
          const depth = frontFace(mesh, undefined, x, z, 1).depth;
          if (gun.location === location)
            expect(Math.abs(depth - y)).toBeGreaterThan(0.01);
          else expect(depth).toBeCloseTo(y, 3);
        }
      }
    }
  },
  60000,
);

itWithModels(
  'rejects a missing rotary band or a different stock family instead of reusing the other mesh',
  async () => {
    const { board, studio, geometry, stock } = await print();
    const source = stock.find((s) => s.id === id)!.roster;
    const mesh = stripMesh(board.original, G.Lower);
    const band = mesh.shells.find(
      (s) =>
        s.lo[0] > 5 &&
        s.hi[0] < 7 &&
        s.lo[1] > 4.9 &&
        s.hi[1] < 5.9 &&
        s.lo[2] > 32,
    )!;
    const edit = new StripEdits(mesh);
    expect(edit.remove(band.triangles)).toBe(true);
    const rotary = source.loadout.find((m) => m.location === L.RIGHT_TORSO)!;
    const replacement = {
      ...source,
      loadout: source.loadout.map((m) =>
        m === rotary
          ? {
              ...source.loadout[0],
              instanceId: m.instanceId,
              location: m.location,
            }
          : m,
      ),
    };
    for (const [low, roster] of [
      [edit.apply(board.original), source],
      [board.original, replacement],
    ] as const) {
      expect(
        pairedQuadBattery(studio.original, low, geometry, roster),
      ).toBeUndefined();
    }
  },
  60000,
);
