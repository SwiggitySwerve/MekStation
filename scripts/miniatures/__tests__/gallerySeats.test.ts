/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { defaultBipedSectionCuts } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  applyFrame,
  frameErrors,
  IDENTITY_FRAME,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing as Facing,
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  sectionTreeForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import {
  getLocationsForConfig,
  hasRearArmor,
  isLegLocation,
} from '@/types/construction/mechConfigHelpers';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry } from '../gallery/types';

import { detailComparison } from '../gallery/registration';
import { seatScene } from '../gallery/seatProjection';
import {
  alternativeGallerySeats,
  fitGallerySeats,
  HEEL_INSET,
  seatContact,
} from '../gallery/seats';
import { createClearanceCheck } from '../gallery/verifyClearance';
import { crosses, meshTree } from '../mounts/checks';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

function box(
  group: G,
  lo: FrameVec3,
  hi: FrameVec3,
  material = M.Armor,
): IMiniatureSurface {
  const [x, y, z] = hi.map((hi, i) => hi - lo[i]);
  const mesh = new BoxGeometry(x, y, z).translate(
    lo[0] + x / 2,
    lo[1] + y / 2,
    lo[2] + z / 2,
  );
  return {
    group,
    material,
    positions: Float32Array.from(mesh.getAttribute('position').array),
    normals: Float32Array.from(mesh.getAttribute('normal').array),
    indices: Uint32Array.from(mesh.getIndex()!.array),
  };
}

function geometry(configuration = C.BIPED, rigid = false): IGalleryGeometry {
  return {
    configuration,
    rigid,
    sections: sectionTreeForConfiguration(configuration).map((n) => n.id),
    waist: 50,
    cockpit: [0, 10, 94, 6, 3],
  };
}

const body = [
  box(G.Lower, [-10, -6, 0], [-4, 0, 25]),
  box(G.Lower, [4, 1, 0], [10, 6, 25]),
  box(G.Upper, [-9, -3, 25], [9, 6, 43]),
  box(G.Upper, [-16, -5, 26], [-10, 12, 42]),
  box(G.Upper, [11, -8, 26], [18, 3, 42]),
  box(G.Upper, [-4, -2, 43], [4, 7, 50]),
  box(G.Upper, [-2, 7, 46], [2, 7.2, 47], M.Eye),
];

describe('gallery hardpoint fitting', () => {
  it.each([
    [1, 25],
    [-1, -25],
    [1, 180],
    [-1, 0],
    [1, 0],
  ])(
    'samples across a straight %i bore with a %i degree roll in its own face plane',
    (direction, degrees) => {
      const radians = (degrees * Math.PI) / 180;
      const frame = {
        ...IDENTITY_FRAME,
        forward: [0, direction, 0] as const,
        up: [Math.sin(radians), 0, Math.cos(radians)] as const,
      };
      const inverse = invertFrame(frame);
      const scene = seatScene(body, geometry(), defaultBipedSectionCuts(body))!;
      const view = scene.along(frame, true);
      const center = view.visible
        .get(L.CENTER_TORSO)!
        .find(({ at }) => Math.abs(at[0]) < 1 && Math.abs(at[2] - 34) < 1)!;
      const [cx, cy, cz] = applyFrame(inverse, center.at);
      for (const [column, row] of [
        [1, 0],
        [0, 1],
      ]) {
        const neighbor =
          view.samples[center.pixel + column + row * view.width]!;
        const [x, y, z] = applyFrame(inverse, neighbor.at);
        expect(x - cx).toBeCloseTo(column / view.density, 6);
        expect(y).toBeCloseTo(cy, 6);
        expect(z - cz).toBeCloseTo(-row / view.density, 6);
        expect(y).toBeCloseTo(direction > 0 ? 6 : 3, 6);
      }
    },
  );

  it('finds actual asymmetric attachment depths and both torso facings without changing source surfaces', () => {
    const input = body.map((s) => s.positions.slice());
    const cuts = defaultBipedSectionCuts(body);
    const seats = fitGallerySeats(body, geometry(), cuts, []);
    expect(seats).toHaveLength(11);
    expect(new Set(seats.map((s) => s.id)).size).toEqual(11);
    expect(seats).toEqual(fitGallerySeats(body, geometry(), cuts, []));
    expect(body.map((s) => s.positions)).toEqual(input);
    for (const loc of getLocationsForConfig(C.BIPED)) {
      const at = seats.filter((s) => s.location === loc);
      expect(at.map((s) => s.facing)).toEqual(
        hasRearArmor(loc) ? [Facing.FRONT, Facing.REAR] : [Facing.FRONT],
      );
    }
    for (const seat of seats) {
      const {
        location,
        anchor: { rest },
        group,
      } = seat;
      const rear = seat.facing === Facing.REAR;
      expect(rest.forward).toEqual([0, rear ? -1 : 1, 0]);
      expect(group).toBe(isLegLocation(location) ? G.Lower : G.Upper);
      expect(seat.customOnly).toBe(true);
      const [x, y, z] = rest.origin;
      if (location === L.HEAD)
        expect(z < 46 || z > 47 || Math.abs(x) > 2).toBe(true);
      if (location === L.LEFT_ARM) expect(x).toBeLessThan(-10);
      if (location === L.RIGHT_ARM) expect(x).toBeGreaterThan(11);
      const supportDepth = rear
        ? -3
        : location === L.LEFT_ARM
          ? 12
          : location === L.RIGHT_ARM
            ? 3
            : location === L.HEAD
              ? 7
              : location === L.LEFT_LEG
                ? 0
                : 6;
      expect((supportDepth - y) * rest.forward[1]).toBeGreaterThan(0);
      expect(Math.abs(y - supportDepth)).toBeLessThan(rest.scale);
      const tree = meshTree(body.filter((s) => s.group === group));
      const single = seatHardware(seat, ['laser.s2'], MountLevel.Board, SIZING);
      expect(crosses(tree, meshTree(single.weapons[0]))).toBe(true);
      // No pair is narrowed onto a plate to share a plain seat.
      expect(() =>
        seatHardware(seat, ['laser.s2', 'laser.s2'], MountLevel.Board, SIZING),
      ).toThrow('One gun per connection point: ' + seat.id);
    }
  });

  it('scales the hardware with the source body and prefers a confirmed physical gun root', () => {
    const half = body.map((s) => ({
      ...s,
      positions: s.positions.map((v) => v / 2),
    }));
    const small = fitGallerySeats(
      half,
      geometry(),
      defaultBipedSectionCuts(half),
      [],
    );
    const full = fitGallerySeats(
      body,
      geometry(),
      defaultBipedSectionCuts(body),
      [],
    );
    expect(small.map((s) => s.id)).toEqual(full.map((s) => s.id));
    for (const [i, s] of small.entries()) {
      expect(s.anchor.rest.scale * 2).toBeCloseTo(full[i].anchor.rest.scale, 4);
      for (const j of [0, 1, 2])
        expect(s.anchor.rest.origin[j] * 2).toBeCloseTo(
          full[i].anchor.rest.origin[j],
          4,
        );
    }
    const seats = fitGallerySeats(
      body,
      geometry(),
      defaultBipedSectionCuts(body),
      [
        {
          kind: 'trim',
          location: L.RIGHT_ARM,
          rear: false,
          center: [15, 3, 39],
          width: 4,
          height: 3,
          removedTriangles: 10,
          capTriangles: 4,
        },
      ],
    );
    const arm = seats.find((s) => s.location === L.RIGHT_ARM)!;
    expect(Math.abs(arm.anchor.rest.origin[0] - 15)).toBeLessThan(0.5);
    expect(Math.abs(arm.anchor.rest.origin[2] - 39)).toBeLessThan(0.5);
    expect(arm.section).toBe(S.RIGHT_UPPER_ARM);

    // The coarser detail level lacks the fine trim but should still meet
    // the same shoulder. Its armor is half a unit further back.
    const coarse = body.slice();
    coarse[4] = box(G.Upper, [11, -8, 26], [18, 2.5, 42]);
    const aligned = fitGallerySeats(
      coarse,
      geometry(),
      defaultBipedSectionCuts(coarse),
      [],
      seats,
    );
    const next = aligned.find((s) => s.location === L.RIGHT_ARM)!;
    expect(next.section).toBe(arm.section);
    expect(next.anchor.rest.origin[0]).toBeCloseTo(
      arm.anchor.rest.origin[0],
      3,
    );
    expect(next.anchor.rest.origin[2]).toBeCloseTo(
      arm.anchor.rest.origin[2],
      3,
    );
    expect(next.anchor.rest.origin[1]).toBeCloseTo(
      arm.anchor.rest.origin[1] - 0.5,
      3,
    );
  });

  it('measures a narrow strip of shared head armor above the coarser neck cut', () => {
    const hull = (front: number) => [
      box(G.Lower, [-4, -2, 0], [4, 6, 25]),
      box(G.Upper, [-4, -2, 42], [4, front, 50]),
    ];
    const neck = (z: number): ISectionCut => ({
      section: S.HEAD,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [0, 0, z], normal: [0, 0, 1] },
    });
    const studio = fitGallerySeats(hull(7), geometry(), [neck(42)], []).find(
      (s) => s.id === 'hd-front',
    )!;
    const { origin, scale } = studio.anchor.rest;
    // The next coarse sample above this cut is more than a plug away.
    // A fine sample still fits on the same armor, slightly further back.
    const edge = origin[2] + 0.36;
    const low = hull(6.9);
    const fit = (z: number) =>
      fitGallerySeats(low, geometry(), [neck(z)], [], [studio]).find(
        (s) => s.id === studio.id,
      )!;
    const board = fit(edge);
    expect(detailComparison([studio], [board])[0].issue).toBeUndefined();
    const rest = board.anchor.rest;
    expect(rest.scale).toBe(scale);
    expect(rest.origin[2]).toBeGreaterThan(edge);
    expect(rest.origin[1] + HEEL_INSET * scale).toBeCloseTo(6.9, 4);
    const gun = seatHardware(board, ['laser.s1'], MountLevel.Board, SIZING)
      .weapons[0];
    expect(crosses(meshTree(gun), meshTree([low[1]]))).toBe(true);
    // At this height the common strip is less than one fine projection
    // pixel high. A sample above the neck still meets the original plug.
    const narrowEdge = origin[2] + 0.405;
    const narrow = fit(narrowEdge);
    expect(narrow.anchor.rest.origin[2]).toBeGreaterThan(narrowEdge);
    expect(narrow.anchor.rest.scale).toBe(scale);
    expect(detailComparison([studio], [narrow])[0].issue).toBeUndefined();
    const tip = seatHardware(narrow, ['laser.s1'], MountLevel.Board, SIZING)
      .weapons[0];
    expect(crosses(meshTree(tip), meshTree([low[1]]))).toBe(true);
    // No common contact remains if the neck is genuinely higher.
    const gap = fit(origin[2] + 1.2);
    expect(gap.anchor.rest.origin[2]).toBeGreaterThan(origin[2] + 1.2);
    expect(detailComparison([studio], [gap])[0].issue).toBe(
      'seat-detail:hd-front',
    );
  });

  it('keeps a rear torso plug on shared armor when the neck moves between detail levels', () => {
    const hull = [
      box(G.Lower, [-6, -5, 0], [6, 4, 30]),
      box(G.Upper, [-6, -7, 30], [6, 5, 50]),
      box(G.Upper, [-4, -11, 35], [4, -7, 44]),
    ];
    const data = { ...geometry(), waist: 64 };
    const neck = (z: number): ISectionCut => ({
      section: S.HEAD,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [0, 0, z], normal: [0, 0, 1] },
      bounds: { lo: [-6, -12, 35], hi: [6, 6, 50] },
      clipBounds: true,
    });
    const studio = fitGallerySeats(hull, data, [neck(40)], []).find(
      (s) => s.id === 'ct-rear',
    )!;
    const board = fitGallerySeats(hull, data, [neck(35.25)], [], [studio]).find(
      (s) => s.id === studio.id,
    )!;
    expect(detailComparison([studio], [board])[0].issue).toBeUndefined();
    expect(board.anchor.rest).toEqual(studio.anchor.rest);
    const { origin, scale } = studio.anchor.rest;
    expect(origin[2]).toBeLessThan(35);
    expect(origin[1] - HEEL_INSET * scale).toBeCloseTo(-7, 4);
    const weapon = seatHardware(board, ['laser.s2'], MountLevel.Board, SIZING)
      .weapons[0];
    expect(crosses(meshTree(weapon), meshTree([hull[1]]))).toBe(true);

    // An actual rear collar outranks the estimated neck margin.
    const stock = fitGallerySeats(
      hull,
      data,
      [neck(40)],
      [
        {
          kind: 'trim',
          rear: true,
          location: L.CENTER_TORSO,
          center: [0, -11, 37],
          width: 2,
          height: 2,
          removedTriangles: 10,
          capTriangles: 4,
        },
      ],
    ).find((s) => s.id === studio.id)!;
    expect(stock.anchor.rest.origin[2]).toBeCloseTo(37, 0);
    expect(
      stock.anchor.rest.origin[1] - HEEL_INSET * stock.anchor.rest.scale,
    ).toBeCloseTo(-11, 4);

    // A forward cockpit whose bounds miss the back plate cannot move its plug.
    const frontOnly: ISectionCut = {
      ...neck(40),
      bounds: { lo: [-6, 1, 35], hi: [6, 6, 50] },
    };
    const rear = (cuts: ISectionCut[]) =>
      fitGallerySeats(hull, data, cuts, []).find((s) => s.id === studio.id)!;
    expect(rear([frontOnly])).toEqual(rear([]));
  });

  it('keeps the fixed cockpit of an articulated quad on the hull below the turret', () => {
    const hull = [
      box(G.Lower, [-10, -3, 0], [10, 7, 30]),
      box(G.Upper, [-6, -4, 30], [6, 4, 50]),
    ];
    const cockpit: ISectionCut = {
      section: S.HEAD,
      group: G.Lower,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [0, 4, 0], normal: [0, 1, 0] },
      bounds: { lo: [-4, 4, 20], hi: [4, 8, 30] },
    };
    const seats = fitGallerySeats(hull, geometry(C.QUAD), [cockpit], []);
    expect(seats.find((s) => s.location === L.HEAD)?.group).toBe(G.Lower);
    expect(seats.find((s) => s.location === L.CENTER_TORSO)?.group).toBe(
      G.Upper,
    );
  });

  it('finds the outer wall of a reversed shell without changing its triangle winding', () => {
    const insideOut = body.slice();
    const indices = body[4].indices.slice().reverse();
    insideOut[4] = { ...body[4], indices };
    const original = indices.slice();
    const seats = fitGallerySeats(
      insideOut,
      geometry(),
      defaultBipedSectionCuts(body),
      [],
    );
    const right = seats.find((s) => s.id === 'ra-front')!;
    expect(right.anchor.rest.origin[1]).toBeGreaterThan(2);
    expect(right.anchor.rest.origin[1]).toBeLessThan(3);
    const weapon = seatHardware(right, ['flamer.s1'], MountLevel.Board, SIZING)
      .weapons[0];
    expect(crosses(meshTree(weapon), meshTree([insideOut[4]]))).toBe(true);
    expect(indices).toEqual(original);
  });

  it('retains an already cleared offset instead of returning to the blocked socket on the board', () => {
    const cuts = defaultBipedSectionCuts(body);
    const socket = {
      location: L.CENTER_TORSO,
      center: [0, 6, 34] as const,
      width: 2,
      height: 2,
      rear: false,
      kind: 'trim' as const,
      removedTriangles: 16,
      capTriangles: 4,
    };
    const first = fitGallerySeats(body, geometry(), cuts, [socket]);
    const cleared = first.map((s) => {
      if (s.id !== 'ct-front') return s;
      const { rest } = s.anchor;
      const origin: FrameVec3 = [
        rest.origin[0] + 1.25,
        rest.origin[1],
        rest.origin[2],
      ];
      return { ...s, anchor: { ...s.anchor, rest: { ...rest, origin } } };
    });
    const board = fitGallerySeats(body, geometry(), cuts, [socket], cleared);
    expect(board.find((s) => s.id === 'ct-front')?.anchor.rest).toEqual(
      cleared.find((s) => s.id === 'ct-front')?.anchor.rest,
    );
  });

  it('sizes a replacement to the gun collar even when the socket sits on a narrow lip', () => {
    const hull = [
      ...body,
      box(G.Upper, [13.5, 3, 37.5], [16.5, 5, 40.5]),
      box(G.Upper, [-0.75, 6, 33], [0.75, 8, 35]),
    ];
    const cuts = defaultBipedSectionCuts(body);
    const sockets = [
      {
        location: L.RIGHT_ARM,
        center: [15, 5, 39] as const,
        width: 3,
        height: 3,
      },
      {
        location: L.CENTER_TORSO,
        center: [0, 8, 34] as const,
        width: 1.5,
        height: 2,
      },
    ].map((s) => ({
      ...s,
      rear: false,
      kind: 'trim' as const,
      removedTriangles: 5,
      capTriangles: 2,
    }));
    const seats = fitGallerySeats(hull, geometry(), cuts, sockets);
    const arm = seats.find((s) => s.id === 'ra-front')!;
    const chest = seats.find((s) => s.id === 'ct-front')!;
    expect(arm.anchor.rest.scale).toBeGreaterThan(0.95);
    expect(chest.anchor.rest.scale).toBeGreaterThan(0.74);
    for (const [seat, root] of [
      [arm, sockets[0]],
      [chest, sockets[1]],
    ] as const) {
      const [x, y, z] = seat.anchor.rest.origin;
      expect(Math.hypot(x - root.center[0], z - root.center[2])).toBeLessThan(
        0.4,
      );
      expect(y).toBeLessThan(root.center[1]);
      expect(y).toBeGreaterThan(root.center[1] - seat.anchor.rest.scale);
      const weapon = seatHardware(
        seat,
        ['missile.lrm.s2.r10'],
        MountLevel.Board,
        SIZING,
      ).weapons[0];
      expect(crosses(meshTree(weapon), meshTree(hull))).toBe(true);
    }
  });

  it('uses a real hand socket only when a stock removal confirms its location', () => {
    const cuts: ISectionCut[] = [
      ...defaultBipedSectionCuts(body).filter(
        (s) => s.section !== S.RIGHT_HAND,
      ),
      {
        section: S.RIGHT_HAND,
        group: G.Upper,
        mode: SectionCutMode.CLIP_AND_CAP,
        plane: { point: [0, 0, 30], normal: [0, 0, -1] },
        bounds: { lo: [11, -8, 26], hi: [18, 3, 30] },
      },
    ];
    const socket = {
      location: L.RIGHT_ARM,
      center: [15, 3, 28] as const,
      width: 2,
      height: 2,
      rear: false,
      kind: 'trim' as const,
      removedTriangles: 16,
      capTriangles: 4,
    };
    const fit = (removals: (typeof socket)[]) =>
      fitGallerySeats(body, geometry(), cuts, removals).find(
        (s) => s.location === L.RIGHT_ARM,
      )!;
    expect(fit([]).section).not.toBe(S.RIGHT_HAND);
    const seat = fit([socket]);
    expect(seat.section).toBe(S.RIGHT_HAND);
    expect(Math.abs(seat.anchor.rest.origin[2] - 28)).toBeLessThan(0.4);
  });

  it('keeps the studio section when a change in depth hides that exact contact on the board', () => {
    const cuts = defaultBipedSectionCuts(body);
    const studio = fitGallerySeats(body, geometry(), cuts, [
      {
        location: L.RIGHT_ARM,
        center: [15, 3, 39],
        width: 3,
        height: 3,
        rear: false,
        kind: 'trim',
        removedTriangles: 15,
        capTriangles: 2,
      },
    ]);
    const coarse = body.slice();
    coarse[4] = box(G.Upper, [11, -8, 26], [18, -1, 42]);
    const next = fitGallerySeats(coarse, geometry(), cuts, [], studio).find(
      (s) => s.id === 'ra-front',
    )!;
    expect(next.section).toBe(S.RIGHT_UPPER_ARM);
    expect(Math.abs(next.anchor.rest.origin[2] - 39)).toBeLessThan(0.5);
    expect(next.anchor.rest.origin[1]).toBeLessThan(-1);
  });

  it('uses declared rear weapons on locations without rear armor only when a matching surface is present', () => {
    const cuts = defaultBipedSectionCuts(body);
    const data = {
      ...geometry(),
      rearLocations: [L.HEAD, L.HEAD, L.RIGHT_ARM, L.LEFT_TORSO],
    };
    const seats = fitGallerySeats(body, data, cuts, []);
    expect(seats).toHaveLength(13);
    for (const [location, y] of [
      [L.HEAD, -2],
      [L.RIGHT_ARM, -8],
    ] as const) {
      const rear = seats.find(
        (s) => s.location === location && s.facing === Facing.REAR,
      )!;
      expect(rear.anchor.rest.forward).toEqual([0, -1, 0]);
      expect(rear.anchor.rest.origin[1]).toBeGreaterThan(y);
      expect(rear.anchor.rest.origin[1]).toBeLessThan(y + 1);
    }
    const hidden = fitGallerySeats(
      [...body, box(G.Lower, [-25, -10, 42], [25, -9, 70])],
      data,
      cuts,
      [],
    );
    expect(
      hidden.filter((s) => s.location === L.HEAD).map((s) => s.facing),
    ).toEqual([Facing.FRONT]);
  });

  it('finds a diagonal rear-facing head contact around a tall center torso', () => {
    const covered = [...body, box(G.Upper, [-11, -10, 25], [11, -8, 50])];
    const cuts = defaultBipedSectionCuts(body).map((c) =>
      c.section === S.HEAD
        ? {
            ...c,
            bounds: { lo: [-4, -2, 43] as const, hi: [4, 7, 50] as const },
          }
        : c,
    );
    const seat = fitGallerySeats(
      covered,
      { ...geometry(), rearLocations: [L.HEAD] },
      cuts,
      [],
    ).find((s) => s.id === 'hd-rear')!;
    expect(seat.section).toBe(S.HEAD);
    const { forward, origin } = seat.anchor.rest;
    expect(forward[1]).toBeLessThanOrEqual(-Math.SQRT1_2);
    expect(forward[0] * origin[0]).toBeGreaterThan(0);
    const weapon = meshTree(
      seatHardware(seat, ['laser.s2'], MountLevel.Board, SIZING).weapons[0],
    );
    expect(crosses(weapon, meshTree([body[5]]))).toBe(true);
    expect(crosses(weapon, meshTree([covered[covered.length - 1]]))).toBe(
      false,
    );
  });

  it('uses the roof for a rear cockpit weapon only if the barrel can clear both shoulders', () => {
    const shoulders = box(G.Lower, [-25, -10, 30], [25, -9, 52]);
    const hull = [...body, shoulders];
    const cuts = defaultBipedSectionCuts(body);
    const data = { ...geometry(), rearLocations: [L.HEAD] };
    const result = fitGallerySeats(hull, data, cuts, []);
    const rear = result.find((s) => s.id === 'hd-rear')!;
    expect(rear.section).toBe(S.HEAD);
    const { rest } = rear.anchor;
    expect(frameErrors(rest)).toEqual([]);
    expect(rest.forward[1]).toBeLessThanOrEqual(-Math.SQRT1_2);
    expect(rest.forward[2]).toBeGreaterThan(0);
    const weapon = meshTree(
      seatHardware(rear, ['laser.s2'], MountLevel.Board, SIZING).weapons[0],
    );
    expect(crosses(weapon, meshTree([body[5]]))).toBe(true);
    expect(crosses(weapon, meshTree([shoulders]))).toBe(false);
    expect(
      fitGallerySeats(hull, data, cuts, [], result).find(
        (s) => s.id === rear.id,
      ),
    ).toEqual(rear);
  });

  it('searches adjacent samples when only a tiny cockpit lip is exposed', () => {
    const hull = [
      box(G.Lower, [5, -6, 0], [10, -4, 50]),
      box(G.Upper, [-0.25, -2, 45], [0.25, 3, 45.31]),
    ];
    const cuts: ISectionCut[] = [
      {
        section: S.HEAD,
        mode: SectionCutMode.CLIP_AND_CAP,
        group: G.Upper,
        plane: { point: [0, 0, 44], normal: [0, 0, 1] },
      },
    ];
    const first = fitGallerySeats(hull, geometry(), cuts, []);
    const head = first.find((s) => s.id === 'hd-front')!;
    const other = alternativeGallerySeats(
      hull,
      geometry(),
      cuts,
      [],
      first,
      head.id,
    );
    expect(other).toHaveLength(1);
    expect(other[0].anchor.rest.origin[0]).toBe(-head.anchor.rest.origin[0]);
    expect(other[0].anchor.rest.origin.slice(1)).toEqual(
      head.anchor.rest.origin.slice(1),
    );
  });

  function raisedLeg(top: number) {
    const hull = [
      box(G.Lower, [-9, -14, 0], [9, -6, top]),
      box(G.Upper, [-8, 2, 25], [8, 6, 50]),
    ];
    const first = fitGallerySeats(hull, geometry(), [], []).find(
      (s) => s.id === 'ct-front',
    )!;
    const clearance = createClearanceCheck(hull, MountLevel.Board, SIZING);
    const check = (seat: typeof first) => {
      const hardware = { seat, styles: ['laser.s2'] as const };
      const gear = clearance.inspect(hardware);
      return clearance.check([hardware], [...hull, ...gear.mesh]);
    };
    return { hull, first, check };
  }

  it('searches past nearby plates that all collide with a raised leg on torso twist', () => {
    const { hull, first, check } = raisedLeg(34);
    expect(check(first)).toContain('twist:ct-front@-3');
    const options = alternativeGallerySeats(
      hull,
      geometry(),
      [],
      [],
      [first],
      first.id,
    );
    const clear = options.find((s) => !check(s).length);
    expect(clear).toBeDefined();
    expect(clear!.section).toBe(first.section);
    expect(clear!.anchor.rest.origin[2]).toBeGreaterThan(34);
    expect(clear!.anchor.rest.scale).toBe(first.anchor.rest.scale);
  });

  it('tries adjacent armor before moving away from a verified studio contact', () => {
    const high = raisedLeg(32);
    expect(high.check(high.first)).toEqual([]);
    const { hull, first, check } = raisedLeg(32.75);
    expect(check(first)).toContain('twist:ct-front@-3');
    const retries = (n: number, reference: (typeof first)[]) =>
      alternativeGallerySeats(
        hull,
        geometry(),
        [],
        [],
        [first],
        first.id,
        n,
        reference,
      );
    const options = retries(4, [high.first]);
    expect(options).toHaveLength(4);
    const clear = options.find((s) => !check(s).length);
    expect(clear).toBeDefined();
    const { origin, scale } = high.first.anchor.rest;
    expect(clear!.anchor.rest.origin[2]).toBeGreaterThan(origin[2]);
    expect(clear!.anchor.rest.origin[2] - origin[2]).toBeLessThan(scale / 2);
    expect(clear!.anchor.rest.scale).toBe(scale);
    // Nearby probes must not suppress the wider search if they fail.
    expect(retries(10, [high.first]).slice(4)).toEqual(retries(6, []));
  });

  it('tries distinct measured patches for an obstructed seat and leaves neighboring seats intact', () => {
    const cuts = defaultBipedSectionCuts(body);
    const seats = fitGallerySeats(body, geometry(), cuts, []);
    const before = JSON.stringify(seats);
    const arm = seats.find((s) => s.location === L.RIGHT_ARM)!;
    const [x, y, z] = arm.anchor.rest.origin;
    // A raised knee blocks the old gun when the pose changes.
    const knee = box(
      G.Lower,
      [x - 1.5, y + 2, z - 1.5],
      [x + 1.5, y + 3, z + 1.5],
    );
    const obstructed = [...body, knee];
    const gun = (seat: typeof arm) =>
      meshTree(
        seatHardware(seat, ['laser.s2'], MountLevel.Board, SIZING).weapons[0],
      );
    const obstacle = meshTree([knee]);
    const armor = meshTree([body[4]]);
    expect(crosses(gun(arm), obstacle)).toBe(true);
    const rank = (id: string, n: number) =>
      alternativeGallerySeats(obstructed, geometry(), cuts, [], seats, id, n);
    const choices = rank(arm.id, 6);
    expect(choices).toHaveLength(6);
    expect(rank(arm.id, 2)).toEqual(choices.slice(0, 2));
    expect(rank('unknown', 1)).toEqual([]);
    expect(rank(arm.id, 0)).toEqual([]);
    const id = arm.id + '-2';
    const renamed = seats.map((s) =>
      s === arm ? { ...s, id, anchor: { ...s.anchor, seatId: id } } : s,
    );
    expect(
      alternativeGallerySeats(
        obstructed,
        geometry(),
        cuts,
        [],
        renamed,
        id,
        1,
      )[0],
    ).toMatchObject({ id, anchor: { seatId: id } });
    expect(JSON.stringify(seats)).toEqual(before);
    const tried = [arm.anchor.rest.origin];
    for (const seat of choices) {
      expect(seat).toMatchObject({
        id: arm.id,
        facing: arm.facing,
        group: arm.group,
        location: arm.location,
      });
      expect(crosses(gun(seat), armor)).toBe(true);
      const p = seat.anchor.rest.origin;
      for (const old of tried)
        expect(
          Math.hypot(p[0] - old[0], p[1] - old[1], p[2] - old[2]),
        ).toBeGreaterThan(0.6);
      tried.push(p);
    }
    expect(choices.some((seat) => !crosses(gun(seat), obstacle))).toBe(true);
    const rear = seats.find((s) => s.facing === Facing.REAR)!;
    const replacements = rank(rear.id, 2);
    expect(replacements).toHaveLength(2);
    for (const s of replacements) {
      expect(s.facing).toBe(Facing.REAR);
      expect(s.anchor.rest.forward).toEqual([0, -1, 0]);
      expect(crosses(gun(s), meshTree([body[2]]))).toBe(true);
    }
  });

  it('omits missing arms and inaccessible visor-only locations instead of inventing attachments', () => {
    const partial = [...body.slice(0, 4), body[6]];
    const seats = fitGallerySeats(
      partial,
      geometry(),
      defaultBipedSectionCuts(body),
      [],
    );
    expect(seats.some((s) => s.location === L.LEFT_ARM)).toBe(true);
    expect(
      seats.some((s) => s.location === L.RIGHT_ARM || s.location === L.HEAD),
    ).toBe(false);
    expect(fitGallerySeats([], geometry(), [], [])).toEqual([]);
  });

  describe('rigid quads with legs above the hull', () => {
    const data = { ...geometry(C.QUAD, true), waist: 70 };
    const cuts: ISectionCut[] = [
      {
        section: S.LEFT_TORSO,
        group: G.Lower,
        mode: SectionCutMode.CLIP_AND_CAP,
        plane: { point: [-5, 0, 0], normal: [-1, 0, 0] },
        bounds: { lo: [-10, -14, 15], hi: [0, 14, 50] },
      },
      {
        section: S.RIGHT_TORSO,
        group: G.Lower,
        mode: SectionCutMode.CLIP_AND_CAP,
        plane: { point: [5, 0, 0], normal: [1, 0, 0] },
        bounds: { lo: [0, -14, 15], hi: [10, 14, 50] },
      },
    ];
    const hull = [
      box(G.Lower, [-10, -12, 15], [10, 12, 28]),
      ...[-20, 20].flatMap((x) =>
        [-18, 18].map((y) =>
          box(G.Lower, [x - 4, y - 3, 0], [x + 4, y + 3, 50]),
        ),
      ),
    ];

    it.each([false, true])(
      'prefers the facing plate over a taller turret across the hull (rear=%s)',
      (rear) => {
        const mesh = [
          ...hull,
          box(G.Lower, [-10, rear ? 8 : -14, 28], [10, rear ? 14 : -8, 44]),
        ];
        const seats = fitGallerySeats(mesh, data, cuts, []);
        const facing = rear ? Facing.REAR : Facing.FRONT;
        for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO, L.CENTER_TORSO]) {
          const seat = seats.find(
            (s) => s.location === location && s.facing === facing,
          )!;
          expect(seatContact(seat)[1]).toBeCloseTo(rear ? -12 : 12);
          const retries = alternativeGallerySeats(
            mesh,
            data,
            cuts,
            [],
            seats,
            seat.id,
            3,
          );
          expect(retries).toHaveLength(3);
          for (const s of retries)
            expect(seatContact(s)[1]).toBeCloseTo(rear ? -12 : 12);
        }
        expect(fitGallerySeats(mesh, data, cuts, [], seats)).toEqual(seats);
      },
    );

    it('keeps a measured barrel on its turret and never relabels high outboard legs as center torso', () => {
      const mesh = [...hull, box(G.Lower, [-10, -14, 28], [10, -8, 44])];
      const seats = fitGallerySeats(mesh, data, cuts, [
        {
          location: L.RIGHT_TORSO,
          rear: false,
          center: [7.5, -8, 40],
          width: 3,
          height: 3,
          kind: 'shell',
          removedTriangles: 40,
          capTriangles: 2,
        },
      ]);
      const seat = seats.find((s) => s.id === 'rt-front')!;
      expect(seatContact(seat)[1]).toBeCloseTo(-8);
      const scene = seatScene(mesh, data, cuts)!;
      for (const rear of [false, true]) {
        const chest = scene.view(rear).visible.get(L.CENTER_TORSO)!;
        expect(chest.length).toBeGreaterThan(0);
        expect(chest.every((s) => Math.abs(s.at[0]) <= 5)).toBe(true);
      }
    });

    it('clears a raised leg by elevating the bore from the actual flank', () => {
      const mesh = [...hull, box(G.Lower, [-12, 18, 0], [-4, 20, 29])];
      const seats = fitGallerySeats(mesh, data, cuts, []);
      const seat = seats.find((s) => s.id === 'lt-front')!;
      expect(seat).toBeDefined();
      expect(seatContact(seat)[1]).toBeLessThanOrEqual(12.001);
      expect(seat.anchor.rest.forward[2]).toBeGreaterThan(0);
      expect(seat.anchor.rest.forward[1]).toBeGreaterThan(Math.SQRT1_2);
      expect(frameErrors(seat.anchor.rest)).toEqual([]);
      expect(fitGallerySeats(mesh, data, cuts, [], seats)).toEqual(seats);
    });
  });

  it.each([C.QUAD, C.QUADVEE, C.TRIPOD])(
    'keeps %s legs on their own shins, even on a rigid body',
    (configuration) => {
      const geometryData = geometry(configuration, true);
      const legs = legChainsForConfiguration(configuration);
      const surfaces = [box(G.Lower, [-11, -4, 25], [11, 4, 50])];
      const cuts: ISectionCut[] = [];
      for (const { location, thigh, shin } of legs) {
        const front =
          location === L.FRONT_LEFT_LEG || location === L.FRONT_RIGHT_LEG;
        const sign =
          location === L.CENTER_LEG ? 0 : location.includes('Left') ? -1 : 1;
        const x = sign * (front && configuration !== C.QUADVEE ? 6 : 11),
          y = front ? 10 : -10;
        surfaces.push(box(G.Lower, [x - 2, y - 2, 0], [x + 2, y + 2, 25]));
        for (const [section, top] of [
          [thigh, 25],
          [shin, 14],
        ] as const)
          cuts.push({
            section,
            group: G.Lower,
            mode: SectionCutMode.CLIP_AND_CAP,
            plane: { point: [0, 0, top], normal: [0, 0, -1] },
            bounds: { lo: [x - 3, y - 4, -1], hi: [x + 3, y + 4, 25] },
          });
      }
      const seats = fitGallerySeats(surfaces, geometryData, cuts, []);
      const coarse = fitGallerySeats(surfaces, geometryData, cuts, [], seats);
      for (const { location, shin } of legs) {
        const hp = seats.find((s) => s.location === location)!;
        expect(hp.section).toBe(shin);
        expect(hp.group).toBe(G.Lower);
        if (
          configuration === C.QUADVEE &&
          (location === L.REAR_LEFT_LEG || location === L.REAR_RIGHT_LEG)
        ) {
          const { forward, origin } = hp.anchor.rest;
          expect(forward[1]).toBeGreaterThan(0);
          expect(forward[0] * origin[0]).toBeGreaterThan(0);
          const same = coarse.find((s) => s.id === hp.id)!;
          expect(same.anchor.rest.forward).toEqual(forward);
          expect(same.anchor.rest.up).toEqual(hp.anchor.rest.up);
          expect(detailComparison([hp], [same])[0].issue).toBeUndefined();
          const weapon = seatHardware(
            hp,
            ['laser.s2'],
            MountLevel.Board,
            SIZING,
          ).weapons[0];
          expect(crosses(meshTree(weapon), meshTree(surfaces))).toBe(true);
        }
        const [, y, z] = hp.anchor.rest.origin;
        expect(z).toBeLessThan(14);
        expect(Math.sign(y)).toBe(
          location === L.FRONT_LEFT_LEG || location === L.FRONT_RIGHT_LEG
            ? 1
            : -1,
        );
      }
    },
  );
});
