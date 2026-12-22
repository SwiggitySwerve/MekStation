/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from '../gallery/types';

import { flankWallCut } from '../gallery/quadRoof';

// A rigid quad: an upright cockpit 2 units either side of the centre line
// and a roof gun 1 unit wide whose shaft centre stands at |x| = 4.
const cockpit: ISectionCut = {
  section: S.HEAD,
  group: G.Lower,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [0, 3, 0], normal: [0, 1, 0] },
  bounds: { lo: [-2, 3, 5], hi: [2, 8, 9] },
};
const flank = (right: boolean): ISectionCut => ({
  section: right ? S.RIGHT_TORSO : S.LEFT_TORSO,
  group: G.Lower,
  mode: Mode.CLIP_AND_CAP,
  clipBounds: true,
  plane: { point: [right ? 5 : -5, 0, 0], normal: [right ? 1 : -1, 0, 0] },
  bounds: { lo: [-9, -6, 2], hi: [9, 6, 9] },
});
const gun = (x: number, y = 4): IRemoval => ({
  location: x > 0 ? L.RIGHT_TORSO : L.LEFT_TORSO,
  rear: false,
  kind: 'trim',
  center: [x, y, 8],
  width: 2,
  height: 2,
  reach: 3,
  axis: { frame: IDENTITY_FRAME, width: 1, height: 1, reach: 3 },
  removedTriangles: 1,
  capTriangles: 1,
});

describe('flankWallCut', () => {
  it('moves either flank plane to the inboard edge of the roof gun shaft', () => {
    for (const right of [true, false]) {
      const side = flank(right);
      const cut = flankWallCut(side, cockpit, gun(right ? 4 : -4));
      expect(cut).toEqual({
        ...side,
        plane: { ...side.plane, point: [right ? 3.5 : -3.5, 0, 0] },
      });
    }
  });

  it('refuses a plane that would reach the cockpit or the side cut top', () => {
    expect(flankWallCut(flank(true), cockpit, gun(2.4))).toBeUndefined();
    expect(flankWallCut(flank(false), cockpit, gun(-2.4))).toBeUndefined();
    expect(flankWallCut(flank(true), cockpit, gun(4, 6))).toBeUndefined();
  });

  it('needs an upright cockpit ahead of the bearing and a bounded, capped flank', () => {
    const side = flank(true);
    const roof = gun(4);
    const tilted = {
      ...cockpit,
      plane: { ...cockpit.plane, normal: [0, 0, 1] as const },
    };
    const behind = {
      ...cockpit,
      plane: { ...cockpit.plane, point: [0, 0, 0] as const },
    };
    expect(flankWallCut(side, tilted, roof)).toBeUndefined();
    expect(flankWallCut(side, behind, roof)).toBeUndefined();
    expect(
      flankWallCut(side, { ...cockpit, bounds: undefined }, roof),
    ).toBeUndefined();
    expect(flankWallCut(side, undefined, roof)).toBeUndefined();
    expect(flankWallCut(undefined, cockpit, roof)).toBeUndefined();
    expect(
      flankWallCut({ ...side, bounds: undefined }, cockpit, roof),
    ).toBeUndefined();
    expect(
      flankWallCut({ ...side, clipBounds: false }, cockpit, roof),
    ).toBeUndefined();
    expect(
      flankWallCut({ ...side, mode: Mode.REMOVE_SHELLS }, cockpit, roof),
    ).toBeUndefined();
    expect(
      flankWallCut(side, cockpit, { ...roof, axis: undefined }),
    ).toBeUndefined();
  });
});
