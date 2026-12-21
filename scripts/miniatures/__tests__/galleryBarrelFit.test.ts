/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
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

describe('artist barrel fit', () => {
  describe('open nozzles across simplified meshes', () => {
    function nozzle(
      fit: IBarrelFit,
      style: 'flamer.s1' | 'flamer.er.s1' | 'flamer.heavy.s2',
    ) {
      return LEVELS.map((level) => {
        const [gun] = seatHardware(
          { ...seat, barrelFit: fit },
          [style],
          level,
        ).weapons;
        const { lo, hi } = groupBounds(
          transformByFrame(gun, invertFrame(rest)),
          seat.group,
        );
        return [hi[0] - lo[0], hi[1], hi[2] - lo[2]];
      });
    }
    it.each(['flamer.s1', 'flamer.er.s1', 'flamer.heavy.s2'] as const)(
      'keeps %s proportional when only the board tessellation fits the opening',
      (style) => {
        // Measured right arm contacts on the Scarecrow and Marauder,
        // Hermes II's chest and the larger Scarecrow head aperture.
        for (const [width, height, front] of [
          [2.765, 2.765, 0.843],
          [2.765, 2.765, 1.94],
          [2.8, 2.76, 4.54],
          [4.01, 3.94, 4.5],
        ]) {
          const pair = nozzle({ width, height, front }, style);
          for (const [x, y, z] of pair) {
            expect(x).toBeLessThanOrEqual(width + 1e-5);
            expect(z).toBeLessThanOrEqual(height + 1e-5);
            expect(y).toBeCloseTo(Math.max(front, Math.min(width, height)), 4);
            expect(x).toBeGreaterThan(Math.min(width, height) / 3);
            expect(x).toBeLessThan(y);
          }
          for (const [i, v] of pair[0].entries())
            expect(Math.abs(pair[1][i] - v)).toBeLessThan(0.1 * v);
        }
      },
    );
    it('applies an explicit style reduction to the housing without moving the flamer tip', () => {
      const fit = { width: 5, height: 5, front: 5.3 };
      const adjusted = {
        ...fit,
        housingScale: 0.8,
        housingStyles: ['flamer.s1'] as const,
      };
      const reduced = nozzle(adjusted, 'flamer.s1');
      for (const [i, [x, y, z]] of nozzle(fit, 'flamer.s1').entries()) {
        expect(reduced[i][0]).toBeCloseTo(x * 0.8, 5);
        expect(reduced[i][2]).toBeCloseTo(z * 0.8, 5);
        expect(reduced[i][1]).toBeCloseTo(y, 5);
      }
      expect(nozzle(adjusted, 'flamer.er.s1')).toEqual(
        nozzle(fit, 'flamer.er.s1'),
      );
    });
  });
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

    it('checks the fitted housing in model units without losing the original envelope', () => {
      const narrow = gun({ ...basic, housingScale: 0.75 });
      expect(compare(narrow, gun(basic))).toMatchObject(mismatch);
      expect(compare(gun(basic), narrow)).toMatchObject(mismatch);
      // A wider print and a narrower replacement can cancel one another.
      const wider = gun({
        ...basic,
        width: 8 / 3,
        height: 8 / 3,
        housingScale: 0.75,
      });
      expect(compare(wider, gun(basic))).toMatchObject(mismatch);
      // The smaller local housing is within tolerance once the seat scale is applied.
      expect(
        compare(gun({ ...basic, housingScale: 0.75 }, 1.1), gun(basic)).issue,
      ).toBeUndefined();
      expect(
        compare(gun({ ...basic, housingScale: 0.8 }), gun(basic)).issue,
      ).toBeUndefined();
    });

    it('compares the exposed reach of each style even when both rims are equally deep', () => {
      const rim = { front: 1.2, styles: ['laser.s1', 'pulse.s1'] } as const;
      const both = gun({ ...basic, rim });
      const one = gun({ ...basic, rim: { ...rim, styles: ['laser.s1'] } });
      // The total length differs by only 20%, but the part past the armor by over 35%.
      expect(compare(both, one)).toMatchObject(mismatch);
      expect(compare(one, both)).toMatchObject(mismatch);
      expect(compare(both, gun(basic))).toMatchObject(mismatch);
      const reordered = gun({
        ...basic,
        rim: { ...rim, styles: ['pulse.s1', 'laser.s1'] },
      });
      expect(compare(both, reordered).issue).toBeUndefined();
    });

    it('checks which styles use the narrow housing even when both scales match', () => {
      const narrow = { ...basic, housingScale: 0.75 };
      const one = gun({ ...narrow, housingStyles: ['pulse.s3'] });
      const other = gun({ ...narrow, housingStyles: ['laser.er.s2'] });
      expect(compare(one, other)).toMatchObject(mismatch);
      expect(compare(other, one)).toMatchObject(mismatch);
      expect(compare(one, gun(narrow))).toMatchObject(mismatch);
      expect(compare(one, one).issue).toBeUndefined();
    });

    it('does not clear non-finite effective dimensions', () => {
      expect(
        compare(gun(basic), gun({ ...basic, housingScale: NaN })),
      ).toMatchObject(mismatch);
    });
  });

  it.each(LEVELS)(
    'keeps raw measurements and selectively exposes only the blocked barrel style on %s',
    (level) => {
      const [base] = fitBarrels([root], [seat]);
      const fit = base.barrelFit!;
      const rim = { front: fit.front + 0.25, styles: [placement.style] };
      const raised = { ...base, barrelFit: { ...fit, rim } };
      const narrow = { ...base, barrelFit: { ...fit, housingScale: 0.8 } };
      const selected = {
        ...base,
        barrelFit: { ...narrow.barrelFit, housingStyles: rim.styles },
      };
      for (const s of [raised, narrow, selected]) {
        expect(checkRegistration([root], [s], [placement])).toEqual([]);
        expect(s.anchor).toBe(base.anchor);
        expect(s.barrelFit).toMatchObject(fit);
        for (const style of [placement.style, 'laser.s2'] as const) {
          const {
            weapons: [mesh],
          } = seatHardware(s, [style], level);
          const { lo, hi } = groupBounds(
            transformByFrame(mesh, invertFrame(bore)),
            s.group,
          );
          expect(hi[1]).toBeCloseTo(
            reach +
              (s === raised && style === placement.style
                ? 0.25 * rest.scale
                : 0),
            4,
          );
          const scale =
            s === narrow || (s === selected && style === placement.style)
              ? 0.8
              : 1;
          expect(hi[0] - lo[0]).toBeCloseTo(axis.width * scale, 4);
          expect(hi[2] - lo[2]).toBeCloseTo(axis.height * scale, 4);
          expect(lo[1]).toBeLessThan(0);
        }
      }
    },
  );
  it('rejects invalid crowding and rim adjustments or an unmeasured axis', () => {
    const valid = { width: 2, height: 2, front: 1 };
    const lip = { front: 1.2, styles: ['laser.s1'] };
    const errors = (fields: object) => {
      const issues: string[] = [];
      validateSeatGeometry(
        { ...seat, barrelFit: { ...valid, ...fields } },
        'test',
        issues,
      );
      return issues.join(' ');
    };
    expect(errors({ rim: lip })).toBe('');
    expect(errors({ housingScale: 0.8 })).toBe('');
    const scoped = { housingScale: 0.8, housingStyles: ['laser.s1'] };
    expect(errors(scoped)).toBe('');
    for (const fields of [
      { rim: null },
      { rim: { ...lip, front: 1 } },
      { rim: { ...lip, front: 2 } },
      { rim: { ...lip, front: NaN } },
      { rim: { ...lip, styles: [] } },
      { rim: { ...lip, styles: ['laser.s1', 'laser.s1'] } },
      { rim: { ...lip, styles: ['stick'] } },
      { rim: { ...lip, styles: ['missile.lrm.s1.r5'] } },
      { housingScale: 0 },
      { housingScale: 0.4 },
      { housingScale: 1.1 },
      { housingScale: NaN },
      { rim: lip, estimated: true },
      { housingScale: 0.9, estimated: true },
      { housingStyles: scoped.housingStyles },
      { ...scoped, estimated: true },
      { ...scoped, housingStyles: null },
      { ...scoped, housingStyles: 'laser.s1' },
      { ...scoped, housingStyles: new Array(1) },
      { ...scoped, housingStyles: [] },
      { ...scoped, housingStyles: ['laser.s1', 'laser.s1'] },
      { ...scoped, housingStyles: ['stick'] },
      { ...scoped, housingStyles: ['missile.lrm.s1.r5'] },
    ])
      expect(errors(fields)).toContain('barrelFit');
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
      } = seatHardware(fit, [placement.style], level);
      const { lo, hi } = groupBounds(
        transformByFrame(mesh, invertFrame(bore)),
        fit.group,
      );
      expect(hi[1]).toBeCloseTo(reach, 4);
      expect(lo[1]).toBeLessThan(0);
      expect(hi[0] - lo[0]).toBeCloseTo(axis.width, 4);
      expect(hi[2] - lo[2]).toBeCloseTo(axis.height, 4);
      expect(checkRegistration([root], [fit], [placement])).toEqual([]);
      // An anchored gun can pass every center ray while pointing too low.
      expect(
        checkRegistration(
          [root],
          [{ ...fit, anchor: seat.anchor }],
          [placement],
        ),
      ).toHaveLength(1);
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
