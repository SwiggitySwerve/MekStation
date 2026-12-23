/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatHardpoint } from '../../miniatureHierarchy/hardpoints';
import type { ModuleStyle } from '../weapons';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { seatHardware } from '../seatHardware';
import { groupBounds, surfaceDigest } from '../surfaces';
import { LEVELS } from '../weaponGeometry';
import { gunFactors } from '../weaponSize';

const SIZING = { tonnage: 65 };

const style = 'missile.lrm.s1.r5';
const pair = [style, style] as const;
const front = 0.65;
const outline = [
  [-1.5, -2.3],
  [1.3, -2.3],
  [1.3, 2.6],
  [-1.5, 2.6],
] as const;
const wells = Array.from({ length: 10 }, (_, i) => ({
  x: i % 2 ? 0.5 : -0.7,
  z: 0.15 + (Math.floor(i / 2) - 2) * 0.9,
  radius: 0.235,
}));
const panel = {
  width: 2.8,
  height: 4.9,
  front,
  profile: { outline, wells },
};
const seat: ISeatHardpoint = {
  id: 'torso',
  group: MechPartGroup.Upper,
  section: SectionId.RIGHT_TORSO,
  location: MechLocation.RIGHT_TORSO,
  facing: HardpointFacing.FRONT,
  customOnly: true,
  collarFront: front,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'torso',
    rest: IDENTITY_FRAME,
  },
  podFace: panel,
  emptyCover: { width: 2.8, height: 4.9, depth: 1.09 },
};

describe.each(LEVELS)('paired torso inserts on %s', (level) => {
  it('fits two independent, flush rows of five on one offset backing', () => {
    const { supports, weapons } = seatHardware(seat, pair, level, SIZING);
    const backing = groupBounds(supports, seat.group);
    expect(weapons).toHaveLength(2);
    expect(backing.lo[1]).toBeCloseTo(-0.44);
    expect(backing.hi[1]).toBeLessThan(front);
    for (const [i, mesh] of weapons.entries()) {
      const { lo, hi } = groupBounds(mesh, seat.group);
      expect(lo[1]).toBeLessThan(backing.hi[1]);
      expect(hi[1]).toBeCloseTo(front, 5);
      expect((hi[0] + lo[0]) / 2).toBeCloseTo(-0.1);
      expect((hi[2] + lo[2]) / 2).toBeCloseTo(0.15 + ((i ? -1 : 1) * 4.9) / 4);
      // Five table tubes are wider than this bay, and spread past it.
      const tube = gunFactors(style, SIZING).mouth!;
      const pitch = tube / 0.96;
      expect(hi[0] - lo[0]).toBeGreaterThan(5 * pitch - 0.01);
      expect(hi[2] - lo[2]).toBeGreaterThan(tube);
      expect(hi[2] - lo[2]).toBeLessThan(tube + 0.5);
      // A dark recessed floor at each opening distinguishes real sleeves
      // from a blank face plate with the same outer bounds.
      const floor = mesh.filter((s) => s.material === MechPartMaterial.Frame);
      const pits = Array.from({ length: 5 }, () => [] as number[]);
      for (const { positions } of floor)
        for (let v = 0; v < positions.length; v += 3) {
          // The rear of the cylinder sits inside the backing. Measure
          // only its visible end, in front of that support.
          if (positions[v + 1] <= backing.hi[1]) continue;
          expect(positions[v + 1]).toBeLessThan(front);
          const column = Math.round((positions[v] + 0.1) / pitch) + 2;
          pits[column].push(positions[v]);
        }
      for (const pit of pits)
        expect(Math.max(...pit) - Math.min(...pit)).toBeGreaterThan(0.6 * tube);
    }
  });

  it('shares no unmatched loadout, reviewed layout or nonstandard panel', () => {
    const digest = (s: ISeatHardpoint, styles: readonly ModuleStyle[]) => {
      const h = seatHardware(s, styles, level, SIZING);
      return surfaceDigest([...h.supports, ...h.weapons.flat()]);
    };
    function unchanged(
      s: ISeatHardpoint,
      styles: readonly ModuleStyle[] = pair,
    ) {
      expect(digest(s, styles)).toBe(
        digest({ ...s, customOnly: false }, styles),
      );
    }
    unchanged(seat, []);
    unchanged(seat, [style]);
    // Where two launchers do not pair, no point takes both.
    const refused = (
      s: ISeatHardpoint,
      styles: readonly ModuleStyle[] = pair,
    ) =>
      expect(() => seatHardware(s, styles, level, SIZING)).toThrow(
        /One gun per connection point/,
      );
    refused(seat, [style, 'missile.srm.s1.r4']);
    refused(seat, ['rocket.s2.r10', 'rocket.s2.r10']);
    refused({ ...seat, allowed: [style] });
    refused({ ...seat, facing: HardpointFacing.REAR });
    refused({ ...seat, weaponLayouts: [] });
    refused({
      ...seat,
      emptyCover: { ...panel, depth: 1.09, retainDoor: true },
    });
    refused({
      ...seat,
      podFace: {
        ...panel,
        width: 4.9,
        height: 2.8,
        profile: {
          outline: outline.map(([x, z]) => [z, -x] as const),
          wells: wells.map(({ x, z, radius }) => ({ x: z, z: -x, radius })),
        },
      },
    });
    refused({ ...seat, podFace: { ...panel, profile: { outline } } });
    refused({
      ...seat,
      podFace: { ...panel, profile: { outline, wells: wells.slice(0, 8) } },
    });
    refused({
      ...seat,
      podFace: { ...panel, profile: { outline, wells, shieldClearance: 0.1 } },
    });
  });
});
