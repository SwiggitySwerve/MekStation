/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import {
  applyFrame,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  SectionCutMode,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionTreeForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ILauncherOutline } from '../gallery/launcherOutline';
import type { IRemoval, IGalleryGeometry } from '../gallery/types';

import { fitPodFaces, pairedBoardSocket, plateRoll } from '../gallery/pods';
import { detailComparison } from '../gallery/registration';
import { seatScene } from '../gallery/seatProjection';
import { HEEL_INSET } from '../gallery/seats';

const geometry: IGalleryGeometry = {
  configuration: C.BIPED,
  sections: sectionTreeForConfiguration(C.BIPED).map((n) => n.id),
  rigid: false,
  cockpit: [0, 12, 90, 5, 3],
  waist: 55,
};
const cut: ISectionCut = {
  section: S.LEFT_UPPER_ARM,
  group: G.Upper,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [-10, 0, 0], normal: [-1, 0, 0] },
};
function armor(width: number) {
  return [G.Upper, G.Lower].map((group) => {
    const mesh =
      group === G.Upper
        ? new BoxGeometry(width, 6, 20).translate(-15, 9, 40)
        : new BoxGeometry(5, 5, 20).translate(0, 0, 10);
    return {
      group,
      material: M.Armor,
      positions: Float32Array.from(mesh.getAttribute('position').array),
      normals: Float32Array.from(mesh.getAttribute('normal').array),
      indices: Uint32Array.from(mesh.getIndex()!.array),
    };
  });
}
const body = armor(9);

function seat(offset: number): ISeatHardpoint {
  return {
    id: 'la-front',
    location: L.LEFT_ARM,
    section: S.LEFT_UPPER_ARM,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'la-front',
      rest: { ...IDENTITY_FRAME, origin: [-15 + offset, 12 - HEEL_INSET, 40] },
    },
  };
}

// Moving the two outer vertices slightly changes the minimum-area rectangle.
// Four original corners and six independently measured bores remain.
function lip(inset: number): ILauncherOutline {
  const x = 2.6 - inset;
  return {
    frame: { ...IDENTITY_FRAME, origin: [-15, 13, 40] },
    outline: [
      [-x, -0.5],
      [-1.3, -3],
      [1.8, -3],
      [x, 0.5],
      [1.3, 3],
      [-1.8, 3],
    ],
    width: 2 * x,
    height: 6,
    wells: [-1.6, 0, 1.6].flatMap((z) =>
      [-0.8, 0.8].map((u) => ({ x: u + inset / 2, z, radius: 0.5 })),
    ),
  };
}
const studio = lip(0),
  board = lip(0.08);
const removal = (face: ILauncherOutline): IRemoval => ({
  location: L.LEFT_ARM,
  rear: false,
  kind: 'shell',
  center: [-15, 12, 40],
  width: 5.2,
  height: 6,
  openings: 6,
  reach: 1,
  removedTriangles: 202,
  capTriangles: 0,
  face,
});
const root = removal(studio);

describe('measured launcher contacts', () => {
  it('uses only continuous clear backing within the same section for a taller custom rack', () => {
    const plate: ILauncherOutline = {
      ...studio,
      width: 6,
      height: 2,
      outline: [
        [-3, -1],
        [3, -1],
        [3, 1],
        [-3, 1],
      ],
      wells: [-2, 0, 2].map((x) => ({ x, z: 0, radius: 0.6 })),
    };
    const face = { ...removal(plate), width: 6, height: 2, openings: 3 };
    const fit = (surfaces: typeof body, seats = [seat(0)]) =>
      fitPodFaces(surfaces, geometry, [cut], [face], seats)[0]?.podFace
        ?.profile;
    expect(fit(body)?.bayHeight).toBeCloseTo(6);
    // The rim itself still fits. A projecting ridge alongside it must not
    // be hidden under a larger custom plate or covered by a second seat.
    const ridge = new BoxGeometry(0.9, 0.8, 0.4).translate(-13, 12.3, 41.4);
    const obstructed = fit([
      ...body,
      {
        ...body[0],
        positions: Float32Array.from(ridge.getAttribute('position').array),
        normals: Float32Array.from(ridge.getAttribute('normal').array),
        indices: Uint32Array.from(ridge.getIndex()!.array),
      },
    ]);
    expect(obstructed?.wells).toHaveLength(3);
    expect(obstructed?.bayHeight).toBeUndefined();
    const shared = fit(body, [seat(0), { ...seat(1), id: 'la-front-2' }]);
    expect(shared?.wells).toHaveLength(3);
    expect(shared?.bayHeight).toBeUndefined();
    const narrow = fit(armor(6.05));
    expect(narrow?.wells).toHaveLength(3);
    expect(narrow?.bayHeight).toBeUndefined();
  });
  it('reseats a nearby displaced plug on actual armor under its own lip', () => {
    const original = seat(0.74);
    const [fitted] = fitPodFaces(body, geometry, [cut], [root], [original]);
    expect(fitted.podFace?.profile?.wells).toHaveLength(6);
    const at = applyFrame(fitted.anchor.rest, [0, HEEL_INSET, 0]);
    const view = seatScene(body, geometry, [cut])!.along(IDENTITY_FRAME, true);
    expect(
      view.visible
        .get(L.LEFT_ARM)
        ?.some(
          (p) =>
            p.group === original.group &&
            p.section === original.section &&
            p.at.every((v, i) => Math.abs(v - at[i]) < 1e-6),
        ),
    ).toBe(true);
    expect(Math.hypot(at[0] + 15, at[2] - 40)).toBeLessThan(1 / view.density);
    expect(fitted.anchor.rest.scale).toBe(original.anchor.rest.scale);
    expect(original).toEqual(seat(0.74));
    for (const [i, w] of fitted.podFace!.profile!.wells!.entries()) {
      const target = studio.wells![i];
      const world = applyFrame(fitted.anchor.rest, [
        w.x,
        fitted.podFace!.front,
        w.z,
      ]);
      const expected = applyFrame(studio.frame, [target.x, 0, target.z]);
      world.forEach((v, k) => expect(v).toBeCloseTo(expected[k], 6));
    }
  });
  it('does not jump from another section, claim a competing socket, or install on a stalk', () => {
    const original = seat(0.74);
    const other = { ...original, section: S.LEFT_FOREARM };
    const second = { ...seat(-0.74), id: 'la-front-2' };
    for (const seats of [[other], [original, second], [seat(1.5)]])
      expect(fitPodFaces(body, geometry, [cut], [root], seats)).toEqual(seats);
    expect(
      fitPodFaces(
        body,
        geometry,
        [cut],
        [root, { ...root, center: [-15.15, 12, 40] }],
        [original],
      ),
    ).toEqual([original]);
    expect(
      fitPodFaces(armor(0.7), geometry, [cut], [root], [original]),
    ).toEqual([original]);
    expect(
      fitPodFaces(
        body,
        geometry,
        [cut],
        [{ ...root, face: undefined }],
        [original],
      ),
    ).toEqual([original]);
  });
  it('requires the backing above the contact to stay on the selected arm section', () => {
    const original = seat(0.74);
    const split: ISectionCut = {
      ...cut,
      section: S.LEFT_FOREARM,
      plane: { point: [0, 0, 40.5], normal: [0, 0, 1] },
    };
    expect(
      fitPodFaces(body, geometry, [cut, split], [root], [original]),
    ).toEqual([original]);
  });
  it('uses the common artist rim and bores when opposite edge simplifications change the apparent roll', () => {
    expect(
      Math.abs(plateRoll(studio.outline) - plateRoll(board.outline)),
    ).toBeGreaterThan(0.2);
    const low = removal({ ...board, wells: board.wells!.slice().reverse() });
    const paired = pairedBoardSocket(low, root);
    expect(paired.face).toBe(studio);
    expect(low.face!.wells).not.toEqual(studio.wells);
    const fit = (r: IRemoval) =>
      fitPodFaces(body, geometry, [cut], [r], [seat(0)]);
    expect(detailComparison(fit(root), fit(paired))[0].issue).toBeUndefined();
  });
  it('rejects a displaced bore, missing corner evidence, or mismatched outer edge even if the center agrees', () => {
    const translate = (x: number) => ({
      ...board,
      frame: { ...board.frame, origin: [-15 + x, 13, 40] as const },
    });
    for (const face of [
      { ...studio, wells: studio.wells!.slice(1) },
      { ...board, wells: undefined },
      { ...board, wells: board.wells!.slice(1) },
      {
        ...board,
        wells: board.wells!.map((w, i) => (i ? w : { ...w, x: w.x + 0.35 })),
      },
      {
        ...board,
        wells: board.wells!.map((w, i) => (i ? w : { ...w, radius: 0.2 })),
      },
      {
        ...board,
        outline: board.outline.map(([x, z]) => [x, z * 0.98] as const),
        height: 5.88,
      },
      translate(0.06),
    ]) {
      const low = removal(face);
      expect(pairedBoardSocket(low, root)).toBe(low);
    }
  });
});
