/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MODULE_STYLES } from '@/components/gameplay/miniatureAssets/weapons';
import {
  BodyRegion,
  isLauncherStyle,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { podCellGeometry } from '@/components/gameplay/miniatureAssets/weapons/podCellGeometry';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { rimClearance } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { fitBlankPanel } from '../gallery/blankPanel';
import { fitCheekBank, pairedCheekBank } from '../gallery/cheekBank';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { checkRegistration, detailComparison } from '../gallery/registration';
import { makeSeat, seatContact } from '../gallery/seats';
import { frontFace } from '../gallery/stripCandidates';
import { galleryEyes, stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps } from './listedGaps.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 100;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

it('compares blank launcher outlines in world space without inventing measured wells', () => {
  const panel = (scale: number, shift = 0) => {
    const seat = makeSeat({
      sample: {
        at: [0, 1, 2],
        pixel: 0,
        group: G.Upper,
        section: S.LEFT_TORSO,
        location: L.LEFT_TORSO,
        incidence: 1,
      },
      score: 0,
      forward: [0, 1, 0],
      up: [0, 0, 1],
      scale,
    });
    const blank = fitBlankPanel(seat, 2, 3);
    const outline = [
      [-1, -0.5],
      [1, -1.5],
      [1, 0.5],
      [-1, 1.5 + shift],
    ].map(([x, z]) => [x / scale, z / scale] as const);
    return { ...blank, podFace: { ...blank.podFace!, profile: { outline } } };
  };
  const studio = panel(1),
    board = panel(0.96);
  const changed = (other: typeof board) =>
    detailComparison([studio], [other])[0].sizeChanged;
  expect(changed(board)).toBe(false);
  expect(changed(panel(0.96, 0.05))).toBe(true);
  const measured = {
    ...board,
    podFace: {
      ...board.podFace,
      profile: {
        ...board.podFace.profile,
        wells: [{ x: 0, z: 0, radius: 0.2 }],
      },
    },
  };
  expect(changed(measured)).toBe(true);
  expect(detailComparison([measured], [studio])[0].sizeChanged).toBe(true);
  const { width, height, front, profile } = studio.podFace;
  const frame = studio.anchor.rest;
  const root = {
    location: studio.location,
    rear: false,
    center: seatContact(studio),
    width,
    height,
    openings: 20,
    kind: 'wells' as const,
    removedTriangles: 0,
    capTriangles: 0,
    face: {
      width,
      height,
      ...profile,
      frame: { ...frame, origin: applyFrame(frame, [0, front, 0]) },
    },
  };
  const placements = [
    {
      instanceId: 'lrm',
      style: 'missile.lrm.s3.r20' as const,
      hardpointId: studio.id,
      section: S.LEFT_TORSO,
    },
  ];
  expect(checkRegistration([root], [studio], placements)).toEqual([
    'seat-collar:Left Torso:front@0',
  ]);
});

const id = 'atlas-as7-d';
const load = galleryPrintFixture(id);

itWithModels(
  'rejects a missing torso, the wrong stock pair or shifted recesses at one detail level',
  async () => {
    const print = await load();
    const bank = pairedCheekBank(print)!;
    expect(bank.studio.outline).toEqual(bank.board.outline);
    expect(
      fitCheekBank(print.studio.original, [], bank.studio),
    ).toBeUndefined();
    expect(
      pairedCheekBank({
        ...print,
        score: { ...print.score, identified: true },
      }),
    ).toBeUndefined();
    const source = print.stock.find((s) => s.id === print.stockId)!;
    const { status } = source;
    const weapons = status.weapons.filter(
      (w) => !w.instanceId.includes('srm-6'),
    );
    expect(
      pairedCheekBank({
        ...print,
        stock: [{ ...source, status: { ...status, weapons } }],
      }),
    ).toBeUndefined();
    const { board } = print;
    // Retain the same nine pockets, shifted relative to the studio plate.
    const surfaces = board.strip.surfaces.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) positions[i] -= 0.5;
      return { ...s, positions };
    });
    expect(
      pairedCheekBank({
        ...print,
        board: { ...board, strip: { ...board.strip, surfaces } },
      }),
    ).toBeUndefined();
  },
  30000,
);

itWithModels(
  'fits both Atlas launchers separately and removes the full cheek plate with the left torso',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record).toMatchObject({
      modelId: 'atlas-r3',
      stockId: id,
      approved: false,
      checks: {
        removals: false,
        paired: 0,
        requested: 7,
        sections: true,
        registration: true,
        custom: true,
        geometry: false,
      },
    });
    expect(record.review).toEqual(
      expect.arrayContaining(['strip-unlabeled:atlas-r3', 'strip-paired:0/7']),
    );
    expect(record.variants.map((v) => v.stockId)).toEqual(job.body.variantIds);
    await expectListedGaps(record);
    const asset = job.body.models.find((m) => m.id === record.modelId)!;
    const stock = (await load()).stock.find((v) => v.id === id)!.roster.loadout;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const fit = record.levels[level];
      const { hardpoints, sectionCuts = [] } = fit.table;
      const left = fit.stockPlacements.filter(
        (p) => p.section === S.LEFT_TORSO,
      );
      expect(left.map((p) => p.hardpointId)).toEqual([
        'lt-front-2',
        'lt-front',
      ]);
      expect(fit.removals).toEqual([]);
      expect(
        fit.warnings.filter((w) => w === 'strip-launcher:Left Torso:front:0/1'),
      ).toHaveLength(2);
      const reports = record.alignment.filter(
        (a) => a.level === level && a.seat.startsWith('lt-front'),
      );
      expect(reports).toHaveLength(2);
      for (const report of reports)
        expect(report).toMatchObject({
          source: 'Fitted seat',
          issue: 'Original axis unmeasured',
        });
      const rack = hardpoints.find((s) => s.id === left[0].hardpointId)!;
      const small = hardpoints.find((s) => s.id === left[1].hardpointId)!;
      expect(rack.podFace?.profile?.outline.length).toBeGreaterThan(4);
      expect(rack.podFace?.profile?.wells).toBeUndefined();
      expect(rack.emptyCover).toBeDefined();
      expect(rack.anchor.rest.forward[2]).toBeGreaterThan(0.2);
      expect(seatContact(rack)[0]).toBeCloseTo(-6.6, 0);
      expect(seatContact(rack)[2]).toBeCloseTo(43.6, 0);
      expect(seatContact(small)[0]).toBeLessThan(-9);
      expect(small.anchor.rest.scale).toBeLessThan(rack.anchor.rest.scale);
      const body = readGalleryLevel(asset, level, directory);
      expect(surfaceDigest(body)).toBe(fit.surfaceHash);
      // A deep replacement can expose the retained lip between tubes or
      // inside a new opening, even though the old holes are all covered.
      const pod = rack.podFace!,
        outline = pod.profile!.outline;
      const local = transformByFrame(body, invertFrame(rack.anchor.rest));
      let gap = Infinity;
      for (const { positions: p } of local) {
        for (let i = 0; i < p.length; i += 3) {
          if (rimClearance(outline, p[i], p[i + 2]) > 0)
            gap = Math.min(gap, pod.front - p[i + 1]);
        }
      }
      expect(gap * rack.anchor.rest.scale).toBeCloseTo(0.265, 2);
      const blank = { ...rack, podFace: { ...pod, profile: { outline } } };
      for (const style of MODULE_STYLES.filter(isLauncherStyle)) {
        const geometry = podCellGeometry(
          pod,
          rack.emptyCover!.depth,
          style,
          BodyRegion.Torso,
        )!;
        expect(geometry.recess).toBeLessThan(gap);
      }
      // The empty plate is the same with or without the measured shield.
      expect(seatHardware(rack, [], level, SIZING)).toEqual(
        seatHardware(blank, [], level, SIZING),
      );
      // The stock tubes of the table size sink no deeper than the shield
      // allows, and no less than that.
      const stockStyle = 'missile.lrm.s3.r20';
      const tube =
        gunFactors(stockStyle, SIZING).mouth! / rack.anchor.rest.scale;
      const [shielded, open] = [pod, blank.podFace].map(
        (face) =>
          podCellGeometry(
            face,
            rack.emptyCover!.depth,
            stockStyle,
            BodyRegion.Torso,
            tube,
          )!,
      );
      expect(shielded.recess).toBeCloseTo(
        Math.min(open.recess, pod.profile!.shieldClearance!),
        6,
      );
      expect(shielded.recess).toBeLessThan(gap);
      const { omittedSections } = fit.damage;
      const base = {
        tonnage: TONNAGE,
        level,
        assetId: asset.id,
        table: fit.table,
        bodySurfaces: body,
      };
      const swap = stock.map((m) =>
        m.instanceId === left[0].instanceId
          ? { ...m, name: 'LRM 10', equipmentId: 'lrm-10' }
          : m,
      );
      expect(
        assembleCustomMount({ ...base, loadout: swap }).placements.find(
          (p) => p.instanceId === left[0].instanceId,
        ),
      ).toMatchObject({ style: 'missile.lrm.s2.r10', hardpointId: rack.id });
      expect(
        assembleCustomMount({ ...base, loadout: [] }).emptyCovers,
      ).toContain(rack.id);
      expect(
        assembleCustomMount({ ...base, loadout: [], omittedSections })
          .emptyCovers,
      ).not.toContain(rack.id);
      const lossFit = assembleCustomMount({
        ...base,
        loadout: stock,
        omittedSections,
      });
      expect(lossFit.placements).toEqual(
        fit.stockPlacements.filter((p) => !omittedSections.includes(p.section)),
      );
      const active = sectionCuts.filter((c) =>
        omittedSections.includes(c.section),
      );
      const loss = segmentBodySurfaces(body, omittedSections, active).surfaces;
      expect(countOpenSeams(body, loss, active)).toBe(0);
      expect(galleryEyes(loss, G.Upper).eye).toEqual(
        galleryEyes(body, G.Upper).eye,
      );
      const before = stripMesh(body, G.Upper),
        after = stripMesh(loss, G.Upper);
      // The inboard column beside the skull used to remain on the center torso.
      for (const z of [41.5, 42.9, 44.1]) {
        expect(frontFace(before, undefined, -5.7, z, 1).depth).toBeGreaterThan(
          4,
        );
        expect(frontFace(after, undefined, -5.7, z, 1).depth).toBeLessThan(0);
      }
    }
  },
  90000,
);
