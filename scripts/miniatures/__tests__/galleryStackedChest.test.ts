import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { repairFragments } from '../gallery/repairFragments';
import { seatContact } from '../gallery/seats';
import { fitShoulderBrackets } from '../gallery/shoulderBrackets';
import { frontFace } from '../gallery/stripCandidates';
import { galleryEyes, stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedBuild } from './listedBuild.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 70;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'thunder-thr-1l';
const load = galleryPrintFixture(id);

itWithModels(
  'fits the Thunder chest rack over a separate center gun and leaves its shoulder laser unmeasured',
  async () => {
    const print = await load();
    const { asset, geometry, stockId, stock } = print;
    const { body } = readGalleryJobs([id]).jobs[0];
    expect(stockId).toBe('thunder-thr-3l');
    expect(stock.map((v) => v.id)).toEqual(body.variantIds);
    expect(print.score).toMatchObject({ paired: 3, requested: 4 });
    const loadouts = stock.map((v) => v.roster.loadout);
    const loadout = loadouts[body.variantIds.indexOf(stockId)];
    let reference: readonly ISeatHardpoint[] | undefined;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const detail = print[level];
      const { paired, strip, cutPlan } = detail;
      const { refined } = cutPlan ?? galleryCutPlan(strip.surfaces, geometry);
      const { surfaces, cuts } = repairFragments(
        strip.surfaces,
        refined,
        C.BIPED,
      )!;
      const { record, stockIssues, stockBacks } = await measureLevel(
        { asset, geometry, body, stockId, loadouts, views: false },
        level,
        detail,
        reference,
      );
      expect(surfaceDigest(surfaces)).toBe(record.surfaceHash);
      expect(record.registrationIssues).toEqual([]);
      await expectListedBuild(asset.id, TONNAGE, body.variantIds, {
        record,
        stockIssues,
        stockBacks,
      });
      // The current stock build itself has a place for every gun.
      expect(stockIssues[body.variantIds.indexOf(stockId)]).toEqual([]);
      expect([
        ...record.issues,
        ...record.customIssues,
        ...record.probeIssues,
        ...record.sectionIssues,
      ]).toEqual([]);
      expect(record.warnings).toEqual(
        expect.arrayContaining([
          'strip-unresolved:Left Torso:front:0/1',
          'strip-review:Right Arm:five-well-arrow',
        ]),
      );
      const { table, stockPlacements } = record;
      const { hardpoints, sectionCuts = [] } = table;
      const root = paired.find((p) => p.location === L.LEFT_TORSO)!;
      const gun = paired.find((p) => p.location === L.CENTER_TORSO)!;
      const face = root.face!;
      const rack = hardpoints.find((s) => s.id === 'lt-front')!;
      const pod = rack.podFace!;
      expect(pod.profile?.wells).toHaveLength(6);
      expect(pod.width * rack.anchor.rest.scale).toBeCloseTo(face.width, 5);
      expect(pod.height * rack.anchor.rest.scale).toBeCloseTo(face.height, 5);
      expect(rack.anchor.rest.forward).toEqual(face.frame.forward);
      for (const [i, w] of face.wells!.entries()) {
        const expected = applyFrame(face.frame, [w.x, 0, w.z]);
        const now = pod.profile!.wells![i];
        const point = applyFrame(rack.anchor.rest, [now.x, pod.front, now.z]);
        point.forEach((v, k) => expect(v).toBeCloseTo(expected[k], 6));
      }
      const left = stockPlacements.filter((p) => p.section === S.LEFT_TORSO);
      expect(left).toHaveLength(2);
      expect(
        left.find((p) => p.instanceId.includes('streak-srm-6'))?.hardpointId,
      ).toBe(rack.id);
      const laser = left.find((p) => p.instanceId.includes('er-medium-laser'))!;
      const seat = hardpoints.find((s) => s.id === laser.hardpointId)!;
      expect(seat.id).not.toBe(rack.id);
      expect(seat.barrelFit).toBeUndefined();
      expect(seat.podFace).toBeUndefined();
      const wall = cuts.find((c) => c.section === S.LEFT_TORSO)!;
      expect(seatContact(seat)[0]).toBeLessThan(wall.plane.point[0]);
      expect(seatContact(seat)[2]).toBeGreaterThan(
        root.center[2] + root.height / 2,
      );

      const base = {
        tonnage: TONNAGE,
        assetId: asset.id,
        level,
        table,
        bodySurfaces: surfaces,
      };
      const swap = assembleCustomMount({
        ...base,
        loadout: record.customLoadout,
      });
      const lrm = record.customLoadout.find(
        (m) => m.location === L.LEFT_TORSO,
      )!;
      expect(lrm.name).toBe('LRM 20');
      expect(
        swap.placements.find((p) => p.instanceId === lrm.instanceId)
          ?.hardpointId,
      ).toBe(rack.id);
      expect(
        assembleCustomMount({ ...base, loadout: [] }).emptyCovers,
      ).toContain(rack.id);
      const arm = sectionSubtree(S.LEFT_UPPER_ARM, C.BIPED);
      expect(
        assembleCustomMount({ ...base, loadout, omittedSections: arm })
          .placements,
      ).toEqual(stockPlacements);
      const omittedSections = sectionSubtree(S.LEFT_TORSO, C.BIPED);
      const damage = assembleCustomMount({ ...base, loadout, omittedSections });
      expect(damage.placements.map((p) => p.hardpointId).sort()).toEqual([
        'ct-front',
        'ra-front',
      ]);
      expect(
        assembleCustomMount({ ...base, loadout: [], omittedSections })
          .emptyCovers,
      ).not.toContain(rack.id);
      const active = sectionCuts.filter((c) =>
        omittedSections.includes(c.section),
      );
      const loss = segmentBodySurfaces(
        surfaces,
        omittedSections,
        active,
      ).surfaces;
      expect(countOpenSeams(surfaces, loss, active)).toBe(0);
      expect(galleryEyes(loss, G.Upper).eye).toEqual(
        galleryEyes(surfaces, G.Upper).eye,
      );
      for (const r of [root, gun]) {
        const [x, , z] = r.center;
        const depth = (mesh: typeof surfaces) =>
          frontFace(stripMesh(mesh, G.Upper), undefined, x, z, 1).depth;
        if (r === root)
          expect(depth(loss)).toBeLessThan(depth(surfaces) - r.width / 4);
        else expect(depth(loss)).toBeCloseTo(depth(surfaces), 5);
      }

      const input = {
        geometry,
        surfaces,
        paired,
        cuts: sectionCuts,
        stock: loadout,
        seats: hardpoints.filter((s) => s !== seat),
      };
      const noLaser = loadout.filter((m) => m.instanceId !== laser.instanceId);
      const shifted = sectionCuts.map((c) =>
        c.section === S.LEFT_TORSO && c.bounds
          ? { ...c, bounds: { ...c.bounds, lo: [-1, 0, 0] as const } }
          : c,
      );
      for (const change of [
        { stock: noLaser },
        { cuts },
        { cuts: shifted },
        { reference: input.seats },
        { paired: [gun, { ...root, openings: 5 }] },
      ])
        expect(fitShoulderBrackets({ ...input, ...change })).toEqual(
          input.seats,
        );
      reference = hardpoints;
    }
  },
  90000,
);

itWithModels(
  'requires a complete front lip over a lower center gun before sharing the breastplate',
  async () => {
    const {
      geometry,
      board: { strip, cutPlan, paired },
    } = await load();
    const { refined } = cutPlan ?? galleryCutPlan(strip.surfaces, geometry);
    const root = paired.find((r) => r.location === L.LEFT_TORSO)!;
    const gun = paired.find((r) => r.location === L.CENTER_TORSO)!;
    const flank = (rows: typeof paired) =>
      registerTorsoCollars(strip.surfaces, refined, rows, C.BIPED).filter(
        (c) => c.section === S.LEFT_TORSO,
      );
    const original = refined.find((c) => c.section === S.LEFT_TORSO)!;
    const adjusted = flank(paired);
    expect(adjusted).toHaveLength(2);
    expect(adjusted[0]).toBe(original);
    expect(adjusted[1].bounds!.lo[2]).toBeGreaterThan(
      gun.center[2] + gun.height / 2,
    );
    for (const invalid of [
      [
        root,
        {
          ...gun,
          center: [
            gun.center[0],
            gun.center[1],
            root.center[2] - root.height,
          ] as const,
        },
      ],
      [root, gun, gun],
      [gun, { ...root, openings: 5 }],
      [gun, { ...root, face: undefined }],
      [gun, { ...root, face: { ...root.face!, projected: true as const } }],
      [gun, { ...root, rear: true }],
    ])
      expect(flank(invalid)).toEqual([original]);
  },
  30000,
);
