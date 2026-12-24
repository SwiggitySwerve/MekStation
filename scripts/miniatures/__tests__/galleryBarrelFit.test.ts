/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { validateSeatGeometry } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import {
  HardpointFacing,
  HardpointAnchorKind,
  type IBarrelFit,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from '../gallery/types';

import { fitBarrels, pairedBarrel, pairedEnvelope } from '../gallery/barrels';
import {
  checkRegistration,
  detailComparison,
  pairedRemovals,
} from '../gallery/registration';
import { HEEL_INSET } from '../gallery/seats';

const rest = {
  ...IDENTITY_FRAME,
  origin: [-9, 5 - HEEL_INSET * 1.3, 32],
  scale: 1.3,
} as const;
const seat: ISeatHardpoint = {
  id: 'la-front',
  group: MechPartGroup.Upper,
  location: MechLocation.LEFT_ARM,
  section: SectionId.LEFT_FOREARM,
  facing: HardpointFacing.FRONT,
  anchor: { kind: HardpointAnchorKind.SEAT, seatId: 'la-front', rest },
};
const pitch = Math.PI / 18;
const bore = {
  ...IDENTITY_FRAME,
  origin: [-9.02, 5, 32.08],
  forward: [0, Math.cos(pitch), Math.sin(pitch)],
  up: [0, -Math.sin(pitch), Math.cos(pitch)],
} as const;
const reach = 6.5;
const tip = applyFrame(bore, [0, reach, 0]);
const axis = {
  frame: { ...bore, origin: tip },
  width: 2.4,
  height: 1.9,
  reach,
};
const root: IRemoval = {
  location: seat.location,
  rear: false,
  center: [-9, 5, 32],
  width: 2.45,
  height: 2.9,
  axis,
  kind: 'shell',
  capTriangles: 0,
  removedTriangles: 90,
};
const placement = {
  hardpointId: seat.id,
  section: seat.section,
  style: 'laser.s3',
  instanceId: 'test',
} as const;

const SIZING = { tonnage: 55 };

describe('artist barrel fit', () => {
  it.each(['flamer.s1', 'flamer.er.s1', 'flamer.heavy.s2'] as const)(
    'draws %s at the table thickness with the muzzle of a measured barrel',
    (style) => {
      // Contacts which used to shape the bell to the printed opening.
      for (const [width, height, front] of [
        [2.765, 2.765, 0.843],
        [2.765, 2.765, 1.94],
        [2.8, 2.76, 4.54],
        [4.01, 3.94, 4.5],
      ])
        for (const level of LEVELS) {
          const [gun] = seatHardware(
            { ...seat, barrelFit: { width, height, front } },
            [style],
            level,
            SIZING,
          ).weapons;
          const { lo, hi } = groupBounds(
            transformByFrame(gun, invertFrame({ ...rest, scale: 1 })),
            seat.group,
          );
          const table = gunExtents(style, level, SIZING);
          expect(hi[0] - lo[0]).toBeCloseTo(table.width, 4);
          expect(hi[2] - lo[2]).toBeCloseTo(table.height, 4);
          expect(hi[1]).toBeCloseTo(front * rest.scale, 4);
        }
    },
  );
  describe('cross-level registration of fitted guns', () => {
    const basic = { width: 2, height: 2, front: 1 };
    const gun = (barrelFit: IBarrelFit, scale = 1) => ({
      ...seat,
      anchor: { ...seat.anchor, rest: { ...rest, scale } },
      barrelFit,
    });
    const compare = (a: ISeatHardpoint, b: ISeatHardpoint) =>
      detailComparison([a], [b])[0];
    const mismatch = { sizeChanged: true, issue: 'seat-detail:' + seat.id };

    it('distinguishes a measured multi-port sleeve from a single barrel on either detail', () => {
      const sleeve = { ...root, sleeveWells: 5 };
      expect(pairedRemovals([sleeve], [root]).size).toBe(0);
      expect(pairedRemovals([sleeve], [{ ...root, sleeveWells: 4 }]).size).toBe(
        0,
      );
      expect(pairedRemovals([sleeve], [sleeve]).size).toBe(1);
      const multi = { ...basic, sleeveWells: 5 };
      expect(compare(gun(multi), gun(basic))).toMatchObject(mismatch);
      expect(compare(gun(multi), gun(multi)).issue).toBeUndefined();
      for (const adjustment of [
        { sleeveWells: 1 },
        { sleeveWells: 2.2 },
        { sleeveWells: NaN },
        { sleeveWells: '5' },
        { ...multi, estimated: true },
        multi,
      ]) {
        const issues: string[] = [];
        validateSeatGeometry(
          { ...seat, barrelFit: { ...basic, ...adjustment } },
          'test',
          issues,
        );
        expect(issues).toHaveLength(adjustment === multi ? 0 : 1);
      }
    });

    it.each(['width', 'height'] as const)(
      'compares the %s in model units, within a quarter of the smaller one',
      (side) => {
        const narrow = gun({ ...basic, [side]: 1.5 });
        expect(compare(narrow, gun(basic))).toMatchObject(mismatch);
        expect(compare(gun(basic), narrow)).toMatchObject(mismatch);
        // The same local size is within tolerance at a larger seat scale.
        expect(
          compare(gun({ ...basic, [side]: 1.5 }, 1.1), gun(basic)).issue,
        ).toBeUndefined();
        expect(
          compare(gun({ ...basic, [side]: 1.6 }), gun(basic)).issue,
        ).toBeUndefined();
      },
    );

    it.each(['width', 'height', 'front'] as const)(
      'never matches a %s that is not a number',
      (side) => {
        const broken = gun({ ...basic, [side]: NaN });
        expect(compare(gun(basic), broken)).toMatchObject(mismatch);
        expect(compare(broken, broken)).toMatchObject(mismatch);
      },
    );
  });

  it('keeps the measured depth of a short paired plug without claiming a bore from its bounding box', () => {
    const high = { ...root, axis: undefined, reach: 0.67 };
    const low = { ...high, reach: 0.7 };
    const envelope = pairedEnvelope(low, high);
    expect(envelope).toEqual({
      width: high.width,
      height: high.height,
      reach: 0.67,
    });
    const [fit] = fitBarrels([{ ...high, envelope }], [seat]);
    expect(fit.barrelFit?.estimated).toBe(true);
    expect(fit.anchor.rest.forward).toEqual(seat.anchor.rest.forward);
    expect((fit.barrelFit!.front - HEEL_INSET) * rest.scale).toBeCloseTo(
      0.67,
      5,
    );
    expect(pairedEnvelope({ ...low, reach: 4 }, high)).toBeUndefined();
    expect(pairedEnvelope({ ...low, width: 1 }, high)).toBeUndefined();
    expect(pairedEnvelope({ ...low, openings: 5 }, high)).toBeUndefined();
    expect(pairedEnvelope({ ...low, axis }, high)).toBeUndefined();
  });
  it('keeps a consistent board support even when simplification closed the studio bore a short distance back', () => {
    const shortened = {
      ...axis,
      frame: { ...axis.frame, origin: applyFrame(bore, [0, reach - 0.21, 0]) },
      reach: reach - 0.21,
    };
    const support = { ...root, axis: undefined, supportAxis: shortened };
    expect(pairedBarrel(support, root)).toBe(axis);
    expect(pairedBarrel(support, { ...root, axis: undefined })).toBeUndefined();
    const offAxis = {
      ...shortened,
      frame: {
        ...shortened.frame,
        origin: applyFrame(bore, [0.3, reach - 0.21, 0]),
      },
    };
    expect(
      pairedBarrel({ ...support, supportAxis: offAxis }, root),
    ).toBeUndefined();
    const short = {
      ...shortened,
      frame: {
        ...shortened.frame,
        origin: applyFrame(bore, [0, reach - 0.7, 0]),
      },
      reach: reach - 0.7,
    };
    expect(
      pairedBarrel({ ...support, supportAxis: short }, root),
    ).toBeUndefined();
  });
  it.each(LEVELS)(
    'fits a measured inclined gun with the correct tip and exposed length on %s',
    (level) => {
      const [fit] = fitBarrels([root], [seat]);
      expect(fit.anchor.rest.forward).toEqual(bore.forward);
      expect(fit.anchor.rest.up).toEqual(bore.up);
      expect(fit.barrelFit).toBeDefined();
      const {
        weapons: [mesh],
      } = seatHardware(fit, [placement.style], level, SIZING);
      const { lo, hi } = groupBounds(
        transformByFrame(mesh, invertFrame(bore)),
        fit.group,
      );
      expect(hi[1]).toBeCloseTo(reach, 4);
      expect(lo[1]).toBeLessThan(0);
      // The measured bore gives the muzzle; the table gives the thickness.
      const table = gunExtents(placement.style, level, SIZING);
      expect(hi[0] - lo[0]).toBeCloseTo(table.width, 4);
      expect(hi[2] - lo[2]).toBeCloseTo(table.height, 4);
      expect(checkRegistration([root], [fit], [placement])).toEqual([]);
      // An anchored gun can pass every center ray while pointing too low.
      expect(
        checkRegistration(
          [root],
          [{ ...fit, anchor: seat.anchor }],
          [placement],
        ),
      ).toHaveLength(1);
      // A points file may move the seat a little. The print is held against
      // the seat as measured, the new place against the armor left there.
      const at = (up: number) => ({
        ...fit,
        anchor: {
          ...fit.anchor,
          rest: { ...fit.anchor.rest, origin: applyFrame(bore, [0, 0, up]) },
        },
      });
      const moved = (up: number, was = fit) => ({
        ...at(up),
        moved: { from: fit.anchor.rest.origin, why: 'test', was },
      });
      expect(checkRegistration([root], [at(0.1)], [placement])).toHaveLength(1);
      expect(checkRegistration([root], [moved(0.1)], [placement])).toEqual([]);
      for (const wrong of [moved(9), moved(0.1, at(0.1))])
        expect(checkRegistration([root], [wrong], [placement])).toHaveLength(1);
      const shallow = {
        ...fit,
        barrelFit: { ...fit.barrelFit!, front: fit.barrelFit!.front / 2 },
      };
      expect(checkRegistration([root], [shallow], [placement])).toHaveLength(1);
      expect(detailComparison([fit], [shallow])[0].issue).toContain(
        'seat-detail',
      );
    },
  );
  it('registers a moved bore only when its backing still covers the measured collar', () => {
    const [fit] = fitBarrels([root], [seat]);
    const plate = {
      center: [0, -0.25, 0],
      size: [4, 1, 4],
    } as const;
    const moved = (up: number, depth = 0) => ({
      ...seat,
      anchor: {
        ...seat.anchor,
        rest: { ...bore, origin: applyFrame(bore, [0, depth, up]) },
      },
      moved: { from: fit.anchor.rest.origin, why: 'test', was: fit },
      saddle: plate,
    });
    const offset = moved(1.5);
    expect(checkRegistration([root], [offset], [placement])).toEqual([]);
    for (const wrong of [
      { ...offset, saddle: undefined },
      { ...offset, moved: undefined },
      moved(2.1),
      moved(1.5, 3),
      { ...offset, saddle: { ...plate, center: [1, 0, 0] as const } },
    ])
      expect(checkRegistration([root], [wrong], [placement])).toHaveLength(1);
  });

  it('requires consistent axes from both prints and a unique measured socket in the correct location', () => {
    const low = { ...root, axis: { ...axis, width: axis.width * 0.94 } };
    expect(pairedBarrel(low, root)?.frame).toEqual(axis.frame);
    for (const other of [
      { ...root, axis: undefined },
      { ...root, rear: true },
      { ...low, axis: { ...axis, frame: { ...IDENTITY_FRAME, origin: tip } } },
      { ...low, axis: { ...axis, height: 5 } },
      { ...low, axis: { ...axis, reach: reach - 1 } },
    ]) {
      expect(pairedBarrel(other, root)).toBeUndefined();
    }
    for (const roots of [
      [root, root],
      [{ ...root, center: [-5, 5, 32] as const }],
      [{ ...root, rear: true }],
      [{ ...root, axis: undefined }],
    ]) {
      expect(fitBarrels(roots, [seat])).toEqual([seat]);
    }
    const [first, second] = fitBarrels(
      [root],
      [seat, { ...seat, id: 'la-front-2' }],
    );
    expect(first.barrelFit).toBeDefined();
    expect(second.barrelFit).toBeUndefined();
  });
  it('refuses nonphysical envelopes and conflicting hardware at the table boundary', () => {
    const valid = { width: 2, height: 3, front: 5 };
    const errors = (barrelFit: unknown, addition = {}) => {
      const out: string[] = [];
      validateSeatGeometry({ ...seat, barrelFit, ...addition }, 'test', out);
      return out.join(' ');
    };
    expect(errors(valid)).toBe('');
    for (const invalid of [
      null,
      false,
      {},
      { ...valid, width: NaN },
      { ...valid, height: -1 },
      { ...valid, front: 0 },
    ]) {
      expect(errors(invalid)).toContain('barrelFit');
    }
    expect(errors(valid, { podFace: valid })).toContain('barrelFit');
  });
});
