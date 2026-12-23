/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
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

import type { IGalleryGeometry, IRemoval } from '../gallery/types';

import { fitBarrels } from '../gallery/barrels';
import { registerTorsoCollars } from '../gallery/collarBounds';
import { fitPodFaces } from '../gallery/pods';
import { detailComparison, checkRegistration } from '../gallery/registration';
import { fitGallerySeats, HEEL_INSET } from '../gallery/seats';
import { addSocketSeats } from '../gallery/sockets';
import { createGalleryVerifier } from '../gallery/verify';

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
const body: IMiniatureSurface[] = [G.Upper, G.Lower].map((group) => {
  const mesh =
    group === G.Upper
      ? new BoxGeometry(8, 6, 20).translate(-14, 9, 40)
      : new BoxGeometry(5, 5, 20).translate(0, 0, 10);
  return {
    group,
    material: M.Armor,
    positions: Float32Array.from(mesh.getAttribute('position').array),
    normals: Float32Array.from(mesh.getAttribute('normal').array),
    indices: Uint32Array.from(mesh.getIndex()!.array),
  };
});
const root = (z: number): IRemoval => ({
  location: L.LEFT_ARM,
  rear: false,
  center: [-14, 12, z],
  width: 2,
  height: 2,
  kind: 'trim',
  capTriangles: 4,
  removedTriangles: 44,
});
const roots = [root(36), root(44)];
const seats = fitGallerySeats(body, geometry, cuts, roots);
const assemble = (hardware: typeof seats) => ({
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
    hardpoints: hardware,
  },
  bodySurfaces: body,
  loadout: ['Medium Laser', 'PPC'].map((name) => ({
    name,
    equipmentId: name,
    instanceId: name,
    location: L.LEFT_ARM,
  })),
});

describe('independent hardpoints for separate printed sockets', () => {
  const bore = (z: number): IRemoval => ({
    ...root(z),
    width: 1.35,
    height: 1.35,
    reach: 4,
    axis: {
      frame: {
        origin: [-14, 16, z],
        forward: [0, 1, 0],
        up: [0, 0, 1],
        scale: 1,
      },
      width: 1.35,
      height: 1.35,
      reach: 4,
    },
  });
  it('keeps a pair of shallow corroborated ferrules separate and their axes explicitly estimated', () => {
    const stub = (z: number): IRemoval => ({
      ...root(z),
      kind: 'shell',
      width: 1.5,
      height: 1.5,
      reach: 0.65,
      envelope: { width: 1.5, height: 1.5, reach: 0.65 },
    });
    const first = stub(38);
    const seed = fitGallerySeats(body, geometry, cuts, [first]);
    const nearby = stub(39.9);
    const pair = [first, nearby];
    const fitted = fitBarrels(
      pair,
      addSocketSeats(body, geometry, cuts, pair, seed),
    );
    expect(fitted).toHaveLength(2);
    expect(fitted.every((s) => s.barrelFit?.estimated)).toBe(true);
    const input = assemble(fitted);
    expect(
      checkRegistration(pair, fitted, assembleCustomMount(input).placements),
    ).toEqual([]);
    expect(
      createGalleryVerifier(
        body,
        input.table,
        input.level,
        TONNAGE,
      ).checkLoadout(input.loadout),
      // Table-size guns touch across openings this close; goes with new points.
    ).toEqual(['collision:la-front[0]/la-front-2[0]']);
    for (const invalid of [
      stub(38.9),
      { ...nearby, envelope: undefined },
      { ...nearby, center: [-14, 18, 39.9] as const },
    ]) {
      expect(
        addSocketSeats(body, geometry, cuts, [first, invalid], seed),
      ).toEqual(seed);
    }
  });
  it('uses two separate small bores where two full launcher boxes would not fit', () => {
    const narrow = [bore(38), bore(39.8)];
    const first = fitGallerySeats(body, geometry, cuts, narrow);
    const seats = fitBarrels(
      narrow,
      addSocketSeats(body, geometry, cuts, narrow, first),
    );
    expect(seats).toHaveLength(2);
    expect(seats.every((s) => s.barrelFit && !s.barrelFit.estimated)).toBe(
      true,
    );
    const input = assemble(seats);
    const { placements } = assembleCustomMount(input);
    expect(checkRegistration(narrow, seats, placements)).toEqual([]);
    expect(
      createGalleryVerifier(
        body,
        input.table,
        input.level,
        TONNAGE,
      ).checkLoadout(input.loadout),
      // Table-size guns touch across openings this close; goes with new points.
    ).toEqual(['collision:la-front[0]/la-front-2[0]']);
    // Two labels for the same opening, an occluded gun, or an uncorroborated
    // neighboring box must not generate another independently measured seat.
    for (const invalid of [
      bore(38.13),
      bore(60),
      { ...bore(39.8), axis: undefined, reach: undefined },
    ]) {
      const seed = fitGallerySeats(body, geometry, cuts, [narrow[0]]);
      expect(
        addSocketSeats(body, geometry, cuts, [narrow[0], invalid], seed),
      ).toEqual(seed);
    }
  });
  it('uses a measured secondary socket at the same physical scale after board simplification', () => {
    const pair = [bore(36), bore(44)];
    const first = fitGallerySeats(body, geometry, cuts, pair);
    const initial = fitBarrels(
      pair,
      addSocketSeats(body, geometry, cuts, pair, first),
    );
    const original = initial[1].anchor.rest;
    const wider = {
      ...initial[1],
      anchor: {
        ...initial[1].anchor,
        rest: {
          ...original,
          scale: original.scale * 1.45,
          origin: [
            original.origin[0],
            12 - HEEL_INSET * original.scale * 1.45,
            original.origin[2],
          ] as const,
        },
      },
    };
    const reference = fitBarrels(pair, [first[0], wider]);
    const next = fitBarrels(
      pair,
      addSocketSeats(body, geometry, cuts, pair, first, reference),
    );
    expect(next[1].anchor.rest).toEqual(reference[1].anchor.rest);
    expect(detailComparison(reference, next).filter((d) => d.issue)).toEqual(
      [],
    );
  });
  it('seats distinct parallel bores in one cast housing only when both real contacts can be retained', () => {
    const first = bore(38);
    const seed = fitGallerySeats(body, geometry, cuts, [first]);
    const nearby = bore(38 + 1.35 * 0.9375);
    const pair = [first, nearby];
    const placed = fitBarrels(
      pair,
      addSocketSeats(body, geometry, cuts, pair, seed),
    );
    expect(placed).toHaveLength(2);
    expect(placed[1].anchor.rest.origin[2]).toBeCloseTo(nearby.center[2]);
    expect(
      placed[1].barrelFit!.width * placed[1].anchor.rest.scale,
    ).toBeCloseTo(1.35);
    for (const invalid of [
      bore(38 + 1.35 * 0.74),
      { ...nearby, axis: undefined },
      {
        ...nearby,
        axis: {
          ...nearby.axis!,
          frame: {
            ...nearby.axis!.frame,
            forward: [0, 0.8, 0.6] as const,
            up: [0, -0.6, 0.8] as const,
          },
        },
      },
    ])
      expect(
        addSocketSeats(body, geometry, cuts, [first, invalid], seed),
      ).toEqual(seed);
  });
  it('uses the exact nose boundary for a launcher when the neighboring wall crosses an open seam', () => {
    const box = new BoxGeometry(16, 10, 20).translate(0, 0, 30);
    const surfaces = [
      {
        ...body[0],
        positions: Float32Array.from(box.getAttribute('position').array),
        normals: Float32Array.from(box.getAttribute('normal').array),
        indices: Uint32Array.from(box.getIndex()!.array),
      },
      {
        ...body[0],
        positions: Float32Array.of(3.82, 5.1, 24, 4.8, 5.1, 24, 4.8, 5.1, 25),
        normals: Float32Array.of(0, 1, 0, 0, 1, 0, 0, 1, 0),
        indices: Uint32Array.of(0, 1, 2),
      },
    ];
    const head: ISectionCut = {
      ...cut,
      section: S.HEAD,
      plane: { point: [0, 2, 34], normal: [0, 1, 0] },
      bounds: { lo: [-3.7, -5, 30], hi: [3.7, 7, 40] },
      clipBounds: true,
    };
    const torso: ISectionCut = {
      ...cut,
      section: S.RIGHT_TORSO,
      plane: { point: [5.9, 0, 0], normal: [1, 0, 0] },
    };
    const mount: IRemoval = {
      ...root(26),
      kind: 'shell',
      location: L.RIGHT_TORSO,
      center: [5.31, 5, 26],
      width: 2.74,
      height: 4,
      reach: 1,
      openings: 6,
      face: {
        frame: {
          origin: [5.31, 6, 26],
          forward: [0, 1, 0],
          up: [0, 0, 1],
          scale: 1,
        },
        width: 2.74,
        height: 4,
        outline: [
          [-1.37, -2],
          [1.37, -2],
          [1.37, 2],
          [-1.37, 2],
        ],
        wells: [-0.66, 0.66].flatMap((x) =>
          [-1.25, 0, 1.25].map((z) => ({ x, z, radius: 0.45 })),
        ),
      },
    };
    const fit = (...roots: IRemoval[]) =>
      registerTorsoCollars(surfaces, [head, torso], roots);
    expect(fit(mount)[1].plane.point[0]).toBe(head.bounds!.hi[0]);
    expect(fit(mount)[0]).toBe(head);
    expect(fit({ ...mount, face: undefined })[1]).toBe(torso);
    expect(
      fit(mount, {
        ...root(26),
        location: L.CENTER_TORSO,
        center: [3, 5, 26],
      })[1],
    ).toBe(torso);
  });
  it('registers a single flank independently and never cuts across the elevated head or a central gun', () => {
    const head: ISectionCut = {
      ...cut,
      section: S.HEAD,
      plane: { point: [0, 0, 45], normal: [0, 0, 1] },
      bounds: { lo: [-4, -10, 42], hi: [4, 12, 50] },
      clipBounds: true,
    };
    const flank: ISectionCut = {
      ...cut,
      section: S.LEFT_TORSO,
      plane: { point: [-15, 0, 0], normal: [-1, 0, 0] },
    };
    const other: ISectionCut = {
      ...cut,
      section: S.RIGHT_TORSO,
      plane: { point: [15, 0, 0], normal: [1, 0, 0] },
    };
    const torso = [head, flank, other];
    const rootAt = (x: number, loc: L = L.LEFT_TORSO): IRemoval => ({
      ...root(36),
      location: loc,
      center: [x, 12, 36],
    });
    const registered = registerTorsoCollars(body, torso, [rootAt(-12)]);
    expect(registered[0]).toBe(head);
    expect(registered[2]).toBe(other);
    expect(registered[1].plane.point[0]).toBeCloseTo(-11);
    for (const rejected of [
      [rootAt(-3)],
      [rootAt(-12), rootAt(-12.5, L.CENTER_TORSO)],
      [{ ...rootAt(-12), rear: true }],
    ]) {
      expect(registerTorsoCollars(body, torso, rejected)).toEqual(torso);
    }
  });
  it('recovers a bare flank shifted across the original contact only when the same plate is visible', () => {
    const shell = new BoxGeometry(18, 10, 20).translate(0, 0, 30);
    const armor: IMiniatureSurface = {
      ...body[0],
      positions: Float32Array.from(shell.getAttribute('position').array),
      normals: Float32Array.from(shell.getAttribute('normal').array),
      indices: Uint32Array.from(shell.getIndex()!.array),
    };
    const head: ISectionCut = {
      ...cut,
      section: S.HEAD,
      plane: { point: [0, 2, 34], normal: [0, 1, 0] },
      bounds: { lo: [-3.7, -5, 30], hi: [3.7, 7, 40] },
      clipBounds: true,
    };
    const torso: ISectionCut = {
      ...cut,
      section: S.LEFT_TORSO,
      plane: { point: [-6.5, 0, 0], normal: [-1, 0, 0] },
    };
    const previous = (x: number, y: number) => ({
      ...seats[0],
      id: 'lt-front',
      section: S.LEFT_TORSO,
      location: L.LEFT_TORSO,
      anchor: {
        ...seats[0].anchor,
        seatId: 'lt-front',
        rest: {
          ...seats[0].anchor.rest,
          scale: 1,
          origin: [x, y - HEEL_INSET, 28] as const,
        },
      },
    });
    const at = previous(-6.2, 5);
    const fit = (ref: typeof at, material = M.Armor) =>
      registerTorsoCollars(
        [{ ...armor, material }],
        [head, torso],
        [],
        C.BIPED,
        [ref],
      );
    const adjusted = fit(at);
    expect(adjusted[0]).toBe(head);
    expect(adjusted[1].plane.point[0]).toBeGreaterThan(-6.2);
    expect(adjusted[1].plane.point[0]).toBeLessThan(-5.5);
    expect(fit(previous(-7, 5))[1]).toBe(torso);
    expect(fit(previous(-6.2, 7))[1]).toBe(torso);
    expect(fit(previous(-5.1, 5))[1]).toBe(torso);
    expect(fit(at, M.Helmet)[1]).toBe(torso);
  });
  it('requires each printed muzzle to line up with a unique occupied stock seat, with the same facing and launcher wells', () => {
    const expanded = addSocketSeats(body, geometry, cuts, roots, seats);
    const { placements } = assembleCustomMount(assemble(expanded));
    expect(checkRegistration(roots, expanded, placements)).toEqual([]);
    expect(
      checkRegistration(roots, expanded, placements.slice(0, 1)),
    ).toHaveLength(1);
    expect(
      checkRegistration([root(36), root(36.01)], expanded, placements),
    ).toHaveLength(1);
    expect(checkRegistration([root(32)], expanded, placements)).toHaveLength(1);
    expect(
      checkRegistration([{ ...root(36), rear: true }], expanded, placements),
    ).toHaveLength(1);
    expect(
      checkRegistration([{ ...root(36), openings: 6 }], expanded, placements),
    ).toHaveLength(1);
    const rack = { ...root(36), openings: 6 };
    const fired = assembleCustomMount({
      ...assemble(seats),
      loadout: [
        {
          instanceId: 'srm',
          equipmentId: 'srm-6',
          name: 'SRM 6',
          location: L.LEFT_ARM,
        },
      ],
    });
    const at = seats[0].anchor.rest.origin[2];
    expect(
      checkRegistration(
        [{ ...rack, center: root(at).center }],
        seats,
        fired.placements,
      ),
    ).toEqual([]);
    expect(
      checkRegistration(
        [{ ...rack, center: root(at).center, openings: 4 }],
        seats,
        fired.placements,
      ),
    ).toHaveLength(1);
  });
  it('flags missing sockets and differences in pose, size or pod dimensions between board and studio', () => {
    const seat = seats[0],
      rest = seat.anchor.rest;
    const pod = {
      ...seat,
      podFace: { width: 6, height: 4, front: 1 },
      emptyCover: { width: 6, height: 4, depth: 1.3 },
    };
    const shift = (by: number) => ({
      ...pod,
      anchor: {
        ...seat.anchor,
        rest: {
          ...rest,
          origin: [
            rest.origin[0] + by,
            rest.origin[1],
            rest.origin[2],
          ] as const,
        },
      },
    });
    const check = (other: typeof seats) =>
      detailComparison([pod], other)[0].issue;
    expect(check([shift(0.05)])).toBeUndefined();
    for (const other of [
      [],
      [seat],
      [shift(rest.scale + 0.01)],
      [{ ...pod, podFace: { ...pod.podFace, height: 2 } }],
      [{ ...pod, emptyCover: undefined }],
      [
        {
          ...pod,
          anchor: { ...pod.anchor, rest: { ...rest, scale: rest.scale * 2 } },
        },
      ],
      [
        {
          ...pod,
          anchor: {
            ...pod.anchor,
            rest: { ...rest, forward: [0, -1, 0] as const },
          },
        },
      ],
    ])
      expect(check(other)).toBe('seat-detail:' + seat.id);
    expect(
      detailComparison(
        [seat],
        [
          {
            ...seat,
            anchor: {
              ...seat.anchor,
              rest: { ...rest, scale: rest.scale / 2 },
            },
          },
        ],
      )[0].issue,
    ).toBeDefined();
  });
  it('fills the measured opening with a launcher or a blank, including a swapped rack of a different rating', () => {
    const rack = { ...root(40), width: 7, height: 4, openings: 9, reach: 1.1 };
    const plugs = fitGallerySeats(body, geometry, cuts, [rack]);
    const fitted = fitPodFaces(body, geometry, cuts, [rack], plugs);
    const [seat] = fitted;
    const { scale, origin } = seat.anchor.rest;
    expect(seat.podFace!.width * scale).toBeCloseTo(7);
    expect(seat.podFace!.height * scale).toBeCloseTo(4);
    expect(origin[1] + seat.podFace!.front * scale).toBeCloseTo(13.1);
    expect(seat.emptyCover!.depth).toBeGreaterThan(seat.podFace!.front);
    const inputs = assemble(fitted);
    const check = createGalleryVerifier(
      body,
      inputs.table,
      inputs.level,
      TONNAGE,
    );
    for (const name of ['LRM 20', 'MML 9', 'Medium Laser']) {
      const loadout = [
        { name, equipmentId: name, instanceId: name, location: L.LEFT_ARM },
      ];
      expect(check.checkLoadout(loadout)).toEqual([]);
    }
    expect(check.checkLoadout([])).toEqual([]);
    expect(assembleCustomMount({ ...inputs, loadout: [] }).emptyCovers).toEqual(
      ['la-front'],
    );
    expect(
      assembleCustomMount({
        ...inputs,
        loadout: [],
        omittedSections: [S.LEFT_UPPER_ARM],
      }).emptyCovers,
    ).toEqual([]);
  });
  it('cannot invent a pod for a deep missing weapon box, unsupported lip, unmatched collar or distant launcher', () => {
    const rack = { ...root(40), width: 7, height: 4, openings: 9, reach: 1.1 };
    const plugs = fitGallerySeats(body, geometry, cuts, [rack]);
    for (const r of [
      { ...rack, reach: 9 },
      { ...rack, width: 19 },
      { ...rack, openings: undefined },
      { ...rack, center: root(48).center },
      { ...rack, rear: true },
    ]) {
      expect(fitPodFaces(body, geometry, cuts, [r], plugs)).toEqual(plugs);
    }
  });
  it('keeps a separate bore for each verified collar even when both guns live on one arm', () => {
    const expanded = addSocketSeats(body, geometry, cuts, roots, seats);
    const input = assemble(expanded);
    const fit = assembleCustomMount(input);
    expect(fit.placements.map((p) => p.hardpointId)).toEqual([
      'la-front',
      'la-front-2',
    ]);
    const heights = expanded
      .map((s) => s.anchor.rest.origin[2])
      .sort((a, b) => a - b);
    expect(Math.abs(heights[0] - 36)).toBeLessThan(0.5);
    expect(Math.abs(heights[1] - 44)).toBeLessThan(0.5);
    expect(expanded.map((s) => s.anchor.seatId)).toEqual(
      expanded.map((s) => s.id),
    );
    expect(
      createGalleryVerifier(
        body,
        input.table,
        input.level,
        TONNAGE,
      ).checkLoadout(input.loadout),
    ).toEqual([]);
    expect(
      assembleCustomMount({ ...input, omittedSections: [S.LEFT_UPPER_ARM] })
        .placements,
    ).toEqual([]);
    expect(
      addSocketSeats(
        body,
        geometry,
        cuts,
        [...roots].reverse(),
        seats,
        expanded,
      ),
    ).toEqual(expanded);
  });
  it('does not add a second plug over the first one, on an invisible socket, or in a different location', () => {
    const one = fitGallerySeats(body, geometry, cuts, [roots[0]]);
    for (const second of [
      root(36.05),
      root(64),
      { ...root(44), rear: true },
      { ...root(44), location: L.RIGHT_ARM },
    ])
      expect(
        addSocketSeats(body, geometry, cuts, [roots[0], second], one),
      ).toEqual(one);
  });
});
