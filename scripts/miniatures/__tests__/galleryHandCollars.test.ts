/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { fitBarrels } from '../gallery/barrels';
import { registerHandCollars } from '../gallery/cutsHandCollars';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { measuredSeat } from '../gallery/registration';
import { makeSeat, seatContact } from '../gallery/seats';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function box(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
): IMiniatureSurface {
  const shape = new BoxGeometry(w, d, h).translate(x, y, z);
  return {
    group: G.Upper,
    material: M.Armor,
    positions: Float32Array.from(shape.getAttribute('position').array),
    normals: Float32Array.from(shape.getAttribute('normal').array),
    indices: Uint32Array.from(shape.getIndex()!.array),
  };
}

function fixture(sign: number) {
  const left = sign < 0;
  const location = left ? L.LEFT_ARM : L.RIGHT_ARM;
  const hand = left ? S.LEFT_HAND : S.RIGHT_HAND;
  const forearm = left ? S.LEFT_FOREARM : S.RIGHT_FOREARM;
  const arm = left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM;
  const torso = left ? S.LEFT_TORSO : S.RIGHT_TORSO;
  const body = [
    box(0, 0, 8, 12, 8, 12),
    box(sign * 7, 5, 8, 4.5, 12, 5),
    box(sign * 7.65, 11.7, 9.5, 3, 2.8, 3),
    box(sign * 8.4, 13.5, 9.5, 0.75, 1.5, 1),
    box(sign * 7, 13.5, 9.5, 0.75, 1.5, 1),
  ];
  const wrist = 11.1;
  const slice = (section: S, y: number): ISectionCut => ({
    section,
    group: G.Upper,
    mode: Mode.CLIP_AND_CAP,
    plane: { point: [sign * 5.75, y, 0], normal: [0, 1, 0] },
    bounds: { lo: [left ? -11 : 5.75, -8, 0], hi: [left ? -5.75 : 11, 20, 18] },
    clipBounds: true,
  });
  const cuts: ISectionCut[] = [
    {
      section: torso,
      group: G.Upper,
      mode: Mode.CLIP_AND_CAP,
      plane: { point: [sign * 3, 0, 0], normal: [sign, 0, 0] },
    },
    {
      section: arm,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      plane: { point: [sign * 5.75, 0, 0], normal: [sign, 0, 0] },
    },
    slice(forearm, 5),
    slice(hand, wrist),
  ];
  const paired: IRemoval[] = [6.65, 8.2].map((x) => ({
    location,
    rear: false,
    kind: 'shell',
    center: [sign * x, 11, 6.75],
    width: 1.2,
    height: 1.2,
    reach: 2,
    removedTriangles: 24,
    capTriangles: 0,
    axis: {
      width: 1.2,
      height: 1.2,
      reach: 2,
      frame: { ...IDENTITY_FRAME, origin: [sign * x, 13, 6.75] },
    },
  }));
  const reference = fitBarrels(
    paired,
    paired.map(({ center }, i) =>
      makeSeat(
        {
          score: 0,
          scale: 0.7,
          forward: IDENTITY_FRAME.forward,
          up: IDENTITY_FRAME.up,
          sample: {
            at: center,
            group: G.Upper,
            section: hand,
            location,
            pixel: i,
            incidence: 1,
          },
        },
        'socket-' + i,
      ),
    ),
  );
  const fit = (parts = body, roots = paired, seats = reference, input = cuts) =>
    registerHandCollars(parts, input, roots, C.BIPED, seats);
  return { body, cuts, paired, reference, fit, hand, forearm, arm, torso };
}

it.each([-1, 1])(
  'cuts behind the whole connected palm and preserves each parent on side %i',
  (sign) => {
    const { body, cuts, fit, hand, forearm, arm, torso, reference } =
      fixture(sign);
    const result = fit();
    expect(result).not.toBe(cuts);
    expect(result.slice(0, 3)).toEqual(cuts.slice(0, 3));
    const wrist = result[3].plane.point[1];
    expect(wrist).toBeLessThan(10.3);
    expect(wrist).toBeGreaterThan(10);
    const clipped = segmentBodySurfaces(body, [hand], result).surfaces;
    const mesh = stripMesh(clipped, G.Upper);
    expect(mesh.shells).toHaveLength(2);
    for (const seat of reference) {
      const [x, , z] = seatContact(seat);
      expect(frontFace(mesh, undefined, x, z, 1).depth).toBeCloseTo(wrist, 4);
      expect(wrist).toBeLessThan(seat.anchor.rest.origin[1]);
    }
    for (const parent of [forearm, arm, torso]) {
      const omitted = sectionSubtree(parent, C.BIPED);
      const before = segmentBodySurfaces(body, omitted, cuts);
      const after = segmentBodySurfaces(body, omitted, result);
      expect(surfaceDigest(after.surfaces)).toEqual(
        surfaceDigest(before.surfaces),
      );
      expect(
        countOpenSeams(
          body,
          after.surfaces,
          result.filter((c) => omitted.includes(c.section)),
        ),
      ).toBe(0);
    }
  },
);

it('rejects ambiguous barrels, another mount owner, unsupported fingers and a second plate through the wrist', () => {
  const { body, cuts, paired, reference, fit, forearm } = fixture(-1);
  expect(fit()).not.toBe(cuts);
  expect(fit(body, [paired[0], paired[0]])).toBe(cuts);
  expect(fit(body, [paired[0], { ...paired[1], axis: undefined }])).toBe(cuts);
  expect(
    fit(body, paired, [reference[0], { ...reference[1], section: forearm }]),
  ).toBe(cuts);
  expect(fit(body, paired, [])).toBe(cuts);
  expect(fit([...body.slice(0, -1), box(-7, 14.5, 9.5, 0.75, 1.5, 1)])).toBe(
    cuts,
  );
  expect(fit([...body, box(-7, 10.7, 6.75, 0.4, 0.2, 0.4)])).toBe(cuts);
  expect(
    fit(body.map((s, i) => (i === 2 ? { ...s, material: M.Helmet } : s))),
  ).toBe(cuts);
  expect(fit([body[0], box(-7, 4.8, 8, 4.5, 12, 5), ...body.slice(2)])).toBe(
    cuts,
  );
});

itWithModels(
  'keeps both Victor lasers on their measured forearm plugs through board simplification',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['victor-vtr-9b']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('victor-vtr-9d');
    expect(record.approved).toBe(false);
    expect(record.variants).toHaveLength(19);
    await expectListedGaps(record);
    for (const level of [record.levels.studio, record.levels.board]) {
      expect(level.registrationIssues).toEqual([]);
      expect(level.sectionIssues).toEqual([]);
      expect(level.probeIssues).toEqual([]);
      expect(level.customIssues).toEqual([]);
      const wrist = level.table.sectionCuts!.find(
        (c) => c.section === S.LEFT_HAND,
      )!;
      const lasers = level.table.hardpoints.filter(
        (s) => s.location === L.LEFT_ARM && !s.extraPoint,
      );
      expect(lasers).toHaveLength(2);
      for (const seat of lasers) {
        expect(seat.section).toBe(S.LEFT_FOREARM);
        const bore = measuredSeat(seat);
        expect(bore.barrelFit).toBeDefined();
        expect(bore.barrelFit?.estimated).toBeUndefined();
        expect(seat.saddle).toBeDefined();
        expect(seatContact(seat)[1]).toBeLessThan(wrist.plane.point[1]);
        const original = record.levels.studio.table.hardpoints.find(
          (p) => p.id === seat.id,
        )!;
        expect(seat.anchor.rest).toEqual(original.anchor.rest);
        expect(bore.barrelFit).toEqual(measuredSeat(original).barrelFit);
      }
    }
    expect(record.checks).toMatchObject({
      paired: 4,
      requested: 4,
      registration: true,
      removals: true,
      sections: true,
      custom: true,
    });
    expect(record.review).toEqual([]);
  },
  120_000,
);
