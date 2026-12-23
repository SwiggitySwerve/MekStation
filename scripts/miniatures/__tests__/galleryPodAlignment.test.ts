/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  SectionCutMode,
  type ISectionCut,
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

import type { IRemoval, IGalleryGeometry } from '../gallery/types';

import { registerPodShoulders } from '../gallery/podBounds';
import { fitPodFaces, pairedBoardSocket } from '../gallery/pods';
import { checkRegistration, detailComparison } from '../gallery/registration';
import { fitGallerySeats, HEEL_INSET } from '../gallery/seats';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;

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
const cuts = [cut];
const armor = (w: number) =>
  [G.Upper, G.Lower].map((group) => {
    const mesh =
      group === G.Upper
        ? new BoxGeometry(w, 6, 20).translate(-15, 9, 40)
        : new BoxGeometry(5, 5, 20).translate(0, 0, 10);
    return {
      group,
      material: M.Armor,
      positions: Float32Array.from(mesh.getAttribute('position').array),
      normals: Float32Array.from(mesh.getAttribute('normal').array),
      indices: Uint32Array.from(mesh.getIndex()!.array),
    };
  });
const angle = Math.PI / 18;
const frame = {
  ...IDENTITY_FRAME,
  origin: [-15, 13, 40.48],
  forward: [0, Math.cos(angle), Math.sin(angle)],
  up: [0, -Math.sin(angle), Math.cos(angle)],
} as const;
const wells = [-2, 0, 2].flatMap((z) =>
  [-1, 1].map((x) => ({ x, z, radius: 0.75 })),
);
const face = {
  frame,
  width: 5,
  height: 7,
  outline: [
    [-2.5, -3.5],
    [2.5, -3.5],
    [2.5, 3],
    [1, 3.5],
    [-2.5, 3.5],
  ] as const,
  wells,
};
const root: IRemoval = {
  location: L.LEFT_ARM,
  rear: false,
  kind: 'shell',
  center: [-15, 12, 40],
  width: 5,
  height: 8,
  openings: 6,
  reach: 1.6,
  face,
  capTriangles: 0,
  removedTriangles: 122,
};
const body = armor(9);
const seats = fitGallerySeats(body, geometry, cuts, [root]);
const fitted = fitPodFaces(body, geometry, cuts, [root], seats);

describe('registration of shaped hardpoint inserts', () => {
  it('carries opposite roll angles on mirrored plates in the hardpoint rotation, not just the well pattern', () => {
    for (const side of [-1, 1]) {
      const roll = (side * 40 * Math.PI) / 180;
      const c = Math.cos(roll),
        s = Math.sin(roll);
      const rotate = (x: number, z: number) =>
        [x * c - z * s, x * s + z * c] as const;
      const outline = [
        [-2.5, -1.5],
        [2.5, -1.5],
        [2.5, 1.5],
        [-2.5, 1.5],
      ].map(([x, z]) => rotate(x, z));
      const marked = [-1.5, 0, 1.5].flatMap((x) =>
        [-0.65, 0.65].map((z) => {
          const [u, v] = rotate(x, z);
          return { x: u, z: v, radius: 0.5 };
        }),
      );
      const extent = (k: number) =>
        Math.max(...outline.map((p) => p[k])) -
        Math.min(...outline.map((p) => p[k]));
      const lip = {
        frame,
        outline,
        width: extent(0),
        height: extent(1),
        wells: marked,
      };
      const [fit] = fitPodFaces(
        body,
        geometry,
        cuts,
        [{ ...root, face: lip }],
        seats,
      );
      const rest = fit.anchor.rest;
      expect(rest.forward).toEqual(frame.forward);
      expect(rest.up[0]).toBeCloseTo(-s, 6);
      expect(rest.up[2]).toBeCloseTo(c * Math.cos(angle), 6);
      expect(fit.podFace!.width * rest.scale).toBeCloseTo(5, 6);
      expect(fit.podFace!.height * rest.scale).toBeCloseTo(3, 6);
      for (const [i, p] of fit.podFace!.profile!.wells!.entries()) {
        const position = applyFrame(rest, [p.x, fit.podFace!.front, p.z]);
        const reference = applyFrame(frame, [marked[i].x, 0, marked[i].z]);
        expect(
          Math.hypot(...position.map((v, j) => v - reference[j])),
        ).toBeLessThan(1e-5);
      }
    }
  });
  it('allows a tall removable launcher hanging from a broad upper mounting plate but refuses a narrow or high-only attachment', () => {
    // Keep the plate parallel to this flat fixture's backing, including
    // the upper lip. A tilted fixture would put the top inside the armor.
    const lip = {
      ...face,
      frame: { ...IDENTITY_FRAME, origin: frame.origin },
      height: 17,
      outline: [
        [-2.5, -8.5],
        [2.5, -8.5],
        [2.5, 8.5],
        [-2.5, 8.5],
      ] as const,
      wells: [-7, -5, -3, -1, 1, 3, 5, 7].flatMap((z) =>
        [-1, 1].map((x) => ({ x, z, radius: 0.7 })),
      ),
    };
    const long: IRemoval = {
      ...root,
      face: lip,
      reach: 7,
      openings: 16,
      height: 17,
    };
    const overhang = (w: number, z: number) => {
      const model = armor(w);
      const p = model[0].positions;
      for (let i = 2; i < p.length; i += 3) p[i] = p[i] === 30 ? z : p[i];
      const selected = fitGallerySeats(model, geometry, cuts, [long]);
      return fitPodFaces(model, geometry, cuts, [long], selected)[0]?.podFace;
    };
    expect(overhang(8, 39)).toBeDefined();
    expect(overhang(0.7, 39)).toBeUndefined();
    expect(overhang(8, 44)).toBeUndefined();
  });
  it('moves a shoulder between a proven torso pod and an arm gun, or inward to take the whole arm pod', () => {
    const shoulder: ISectionCut = {
      ...cut,
      plane: { ...cut.plane, point: [-15.5, 0, 0] },
    };
    const flank: ISectionCut = {
      ...cut,
      section: S.LEFT_TORSO,
      plane: { ...cut.plane, point: [-9, 0, 0] },
    };
    for (const arm of [true, false]) {
      const rack = { ...root, location: arm ? L.LEFT_ARM : L.LEFT_TORSO };
      const gun: IRemoval = {
        ...root,
        location: arm ? L.LEFT_TORSO : L.LEFT_ARM,
        face: undefined,
        openings: undefined,
        width: 1,
        center: [arm ? -11 : -19, 12, 32],
      };
      const [adjusted, other] = registerPodShoulders(
        body,
        [shoulder, flank],
        [rack, gun],
      );
      expect(other).toBe(flank);
      const wall = adjusted.plane.point[0];
      if (arm) expect(wall).toBeGreaterThan(-12.5);
      else expect(wall).toBeLessThan(-17.5);
      expect(wall).toBeGreaterThan(-18.5);
      expect(wall).toBeLessThan(-11.5);
    }
    const conflict = { ...root, location: L.LEFT_TORSO };
    expect(
      registerPodShoulders(body, [shoulder, flank], [root, conflict]),
    ).toEqual([shoulder, flank]);
  });
  it('uses the same measured lip for a corresponding coarse opening, rejecting a changed position, direction, rating or extent', () => {
    const low = { ...root, face: { ...face, wells: undefined } };
    const paired = pairedBoardSocket(low, root);
    expect(paired.face).toEqual(face);
    expect(low.face.wells).toBeUndefined();
    for (const bad of [
      { ...low, location: L.LEFT_TORSO },
      { ...low, openings: 7 },
      { ...low, rear: true },
      { ...low, face: { ...low.face, height: 4 } },
      {
        ...low,
        face: {
          ...low.face,
          frame: { ...frame, origin: [-15, 13, 41] as const },
        },
      },
      {
        ...low,
        face: {
          ...low.face,
          frame: { ...IDENTITY_FRAME, origin: frame.origin },
        },
      },
      { ...low, face: undefined },
    ]) {
      expect(pairedBoardSocket(bad, root)).toBe(bad);
    }
  });
  it('reconstructs every measured well at the lip while keeping the original contact', () => {
    const seat = fitted[0],
      rest = seat.anchor.rest;
    expect(rest.forward).toEqual(frame.forward);
    expect(applyFrame(rest, [0, HEEL_INSET, 0])).toEqual(
      applyFrame(seats[0].anchor.rest, [0, HEEL_INSET, 0]),
    );
    for (const [i, p] of seat.podFace!.profile!.wells!.entries()) {
      const expected = applyFrame(frame, [wells[i].x, 0, wells[i].z]);
      const actual = applyFrame(rest, [p.x, seat.podFace!.front, p.z]);
      for (let j = 0; j < 3; j++) expect(actual[j]).toBeCloseTo(expected[j], 6);
    }
  });
  it('does not use a single narrow stalk, a reversed face, or an incomplete bore list as support for a whole insert', () => {
    const stalk = armor(0.75);
    const narrow = fitGallerySeats(stalk, geometry, cuts, [root]);
    expect(narrow.length).toBeGreaterThan(0);
    expect(fitPodFaces(stalk, geometry, cuts, [root], narrow)).toEqual(narrow);
    for (const bad of [
      { ...face, wells: wells.slice(1) },
      { ...face, frame: { ...frame, forward: [0, -1, 0] as const } },
    ]) {
      expect(
        fitPodFaces(body, geometry, cuts, [{ ...root, face: bad }], seats),
      ).toEqual(seats);
    }
  });
  it('will not certify a generic launcher or a moved well pattern in place of the measured insert', () => {
    const input = {
      tonnage: TONNAGE,
      assetId: 'fixture',
      level: MountLevel.Board,
      table: {
        version: 1 as const,
        chassisId: 'fixture',
        configuration: C.BIPED,
        sections: geometry.sections,
        source: ChassisSource.GALLERY_CANDIDATE,
        joints: [],
        sectionCuts: cuts,
        hardpoints: fitted,
      },
      bodySurfaces: body,
      loadout: [
        {
          instanceId: 'srm',
          equipmentId: 'srm-6',
          name: 'SRM 6',
          location: L.LEFT_ARM,
        },
      ],
    };
    const { placements } = assembleCustomMount(input);
    expect(checkRegistration([root], seats, placements)).toHaveLength(1);
    expect(checkRegistration([root], fitted, placements)).toEqual([]);
    const pod = fitted[0].podFace!,
      profile = pod.profile!;
    const offset = {
      ...profile,
      wells: profile.wells!.map((w) => ({ ...w, z: w.z + 0.25 })),
    };
    const smaller = {
      ...profile,
      wells: profile.wells!.map((w) => ({ ...w, radius: w.radius * 0.1 })),
    };
    for (const shape of [offset, smaller, undefined]) {
      const changed = [{ ...fitted[0], podFace: { ...pod, profile: shape } }];
      expect(checkRegistration([root], changed, placements)).toHaveLength(1);
      expect(detailComparison(fitted, changed)[0].issue).toBeDefined();
    }
  });
});
