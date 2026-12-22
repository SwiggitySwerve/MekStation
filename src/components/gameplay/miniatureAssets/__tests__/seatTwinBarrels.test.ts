/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ModuleStyle } from '../weapons';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { seatHardware } from '../seatHardware';
import { groupBounds, surfaceDigest } from '../surfaces';
import { LEVELS } from '../weaponGeometry';

const measured = { width: 3.2, height: 3.05, front: 9.6 };
const arm: ISeatHardpoint = {
  id: 'ra-front',
  group: G.Upper,
  location: L.RIGHT_ARM,
  section: SectionId.RIGHT_FOREARM,
  facing: HardpointFacing.FRONT,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'ra-front',
    rest: IDENTITY_FRAME,
  },
  collarFront: 1,
  barrelFit: measured,
};
const estimated = {
  ...arm,
  barrelFit: { ...measured, estimated: true },
} as const;
const lasers = ['laser.s2', 'laser.s2'] as const;
const mixed = ['ppc.er.s2', 'pulse.s2'] as const;

describe.each(LEVELS)('two guns in a measured barrel on %s', (level) => {
  function fit(seat: ISeatHardpoint, styles: readonly ModuleStyle[]) {
    const hardware = seatHardware(seat, styles, level);
    return {
      plate: surfaceDigest(hardware.supports),
      guns: hardware.weapons.map((gun) => groupBounds(gun, G.Upper)),
      hash: surfaceDigest(hardware.weapons.flat()),
    };
  }

  it('keeps the original muzzle plane and left-right clearance of twin chin lasers', () => {
    const chin = {
      ...arm,
      location: L.CENTER_TORSO,
      collarFront: 1,
      section: SectionId.CENTER_TORSO,
      barrelFit: { width: 2.31, height: 2.31, front: 7.66 },
    };
    const { guns, plate } = fit(chin, lasers);
    expect(guns).toHaveLength(2);
    expect(guns[1].lo[0] - guns[0].hi[0]).toBeCloseTo(0.1155, 5);
    const ordinary = fit(
      { ...chin, barrelFit: { ...chin.barrelFit, estimated: true } },
      lasers,
    );
    expect(plate).toEqual(ordinary.plate);
    for (const [i, gun] of guns.entries()) {
      expect(gun.hi[1]).toBeCloseTo(chin.barrelFit.front, 5);
      expect(gun.lo[1]).toBeLessThan(chin.collarFront);
      for (const axis of [0, 2] as const) {
        expect(gun.lo[axis]).toEqual(ordinary.guns[i].lo[axis]);
        expect(gun.hi[axis]).toEqual(ordinary.guns[i].hi[axis]);
      }
    }
  });

  it('opens up the long laser optics inside the same plug envelope', () => {
    function lensWidth(seat: ISeatHardpoint) {
      const [gun] = seatHardware(seat, lasers, level).weapons;
      const { lo, hi } = groupBounds(
        gun.filter((surface) => surface.material === M.Eye),
        G.Upper,
      );
      return hi[0] - lo[0];
    }
    expect(lensWidth(arm)).toBeGreaterThan(lensWidth(estimated));
  });

  it('restores the longer gun without flattening a mixed pair to equal lengths', () => {
    const { guns } = fit(arm, mixed);
    expect(guns[0].hi[1]).toBeCloseTo(measured.front, 5);
    expect(guns[1].hi[1]).toBeLessThan(guns[0].hi[1]);
    expect(guns[1].hi[1]).toBeGreaterThan(fit(estimated, mixed).guns[1].hi[1]);
    expect(guns[0].hi[0]).toBeLessThan(guns[1].lo[0]);
  });

  it('preserves shallow, estimated and clearance-limited pairs, racks and larger groups', () => {
    for (const styles of [lasers, mixed] as const) {
      const original = fit(estimated, styles).hash;
      const narrow = { ...arm, plugWidth: 1.4 };
      const narrowEstimate = { ...estimated, plugWidth: 1.4 };
      expect(fit(narrow, styles).hash).toEqual(
        fit(narrowEstimate, styles).hash,
      );
      for (const change of [
        { front: 2.5 },
        { sleeveWells: 2 },
        { housingScale: 0.9 },
      ]) {
        expect(
          fit({ ...arm, barrelFit: { ...measured, ...change } }, styles).hash,
        ).toEqual(original);
      }
    }
    for (const styles of [
      ['laser.s2', 'missile.lrm.s1.r5'],
      [...lasers, 'laser.s2'],
    ] as const) {
      expect(fit(arm, styles).hash).toEqual(fit(estimated, styles).hash);
    }
  });
});
