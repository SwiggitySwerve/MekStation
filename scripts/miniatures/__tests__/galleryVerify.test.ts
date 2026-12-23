/**
 * Tiny discontinuities are deliberate. The verifier must not let another
 * weapon or motion group mask the faulty part.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  gunExtents,
  type IGunSizing,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  composeFrames,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { validateSeatGeometry } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  SectionCutMode,
  type IChassisHardpointTable,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { createGalleryVerifier } from '../gallery/verify';
import { createClearanceCheck, muzzleRays } from '../gallery/verifyClearance';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/components/gameplay/miniatureAssets/assembleCustomMount', () => {
  const actual = jest.requireActual<
    typeof import('@/components/gameplay/miniatureAssets/assembleCustomMount')
  >('@/components/gameplay/miniatureAssets/assembleCustomMount');
  return { assembleCustomMount: jest.fn(actual.assembleCustomMount) };
});
jest.mock('../gallery/verifySeams', () => {
  const actual = jest.requireActual<typeof import('../gallery/verifySeams')>(
    '../gallery/verifySeams',
  );
  return { countOpenSeams: jest.fn(actual.countOpenSeams) };
});

function box(
  group: G,
  center: FrameVec3,
  size: FrameVec3,
  material = M.Armor,
): IMiniatureSurface {
  const geo = new BoxGeometry(...size).translate(...center);
  return {
    positions: new Float32Array(geo.getAttribute('position').array),
    indices: new Uint32Array(geo.getIndex()!.array),
    normals: new Float32Array(geo.getAttribute('normal').array),
    material,
    group,
  };
}

const chest = box(G.Upper, [0, -2, 12], [14, 4, 8]);
const legs = box(G.Lower, [0, -2, 4], [10, 4, 6]);
const visor = box(G.Upper, [0, 0, 15], [2, 0.3, 1], M.Eye);
const body = [chest, legs, visor];

const laser = {
  instanceId: 'l',
  equipmentId: 'medium-laser',
  name: 'Medium Laser',
  location: L.LEFT_TORSO,
};
function seat(id = 'port', origin: FrameVec3 = [-3, -0.2, 12]): ISeatHardpoint {
  return {
    id,
    group: G.Upper,
    section: S.LEFT_TORSO,
    location: laser.location,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { ...IDENTITY_FRAME, origin },
    },
  };
}
const arm: ISectionCut = {
  section: S.LEFT_UPPER_ARM,
  group: G.Upper,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [-4, 0, 0], normal: [-1, 0, 0] },
};
const torso: ISectionCut = {
  ...arm,
  section: S.LEFT_TORSO,
  plane: { point: [-2, 0, 0], normal: [-1, 0, 0] },
};
const table: IChassisHardpointTable = {
  version: 1,
  chassisId: 'fixture',
  source: ChassisSource.PREPARED_BODY,
  configuration: MechConfiguration.BIPED,
  sections: [S.PELVIS, S.CENTER_TORSO, S.LEFT_TORSO, S.LEFT_UPPER_ARM],
  joints: [],
  hardpoints: [seat()],
  sectionCuts: [arm, torso],
};

describe('gallery loadout verification', () => {
  it.each([MountLevel.Board, MountLevel.Studio])(
    'accepts connected weapons and ignores internal gear at %s detail',
    (level) => {
      const verifier = createGalleryVerifier(body, table, level, TONNAGE);
      expect(
        verifier.checkLoadout([
          laser,
          {
            ...laser,
            instanceId: 'hs',
            name: 'Heat Sink',
            equipmentId: 'heat-sink',
          },
        ]),
      ).toEqual([]);
      expect(
        verifier.checkLoadout([{ ...laser, instanceId: 'second' }]),
      ).toEqual([]);
      expect(verifier.checkLoadout([])).toEqual([]);
    },
  );

  it('reports omitted or repeated exterior IDs and rear guns routed to front seats', () => {
    const v = createGalleryVerifier(body, table, MountLevel.Board, TONNAGE);
    expect(v.checkLoadout([{ ...laser, location: L.HEAD }])).toContain(
      'missing:l',
    );
    expect(v.checkLoadout([laser, laser])).toContain('duplicate:l');
    expect(v.checkLoadout([{ ...laser, isRearMounted: true }])).toContain(
      'facing:l@port',
    );
  });

  it('rechecks a seat moved or resized under the same id without corrupting the original fit', () => {
    const v = createGalleryVerifier(body, table, MountLevel.Board, TONNAGE);
    const moved = seat('port', [-3, 10, 12]);
    const current = seat();
    const shrunk = {
      ...current,
      anchor: {
        ...current.anchor,
        rest: { ...current.anchor.rest, scale: 0.01 },
      },
    };
    expect(v.checkLoadout([laser])).toEqual([]);
    expect(
      v.checkLoadout([laser], { ...table, hardpoints: [moved] }),
    ).toContain('floating:port[0]');
    // A seat's scale never resizes the gun, so the same full-size gun passes.
    expect(v.checkLoadout([laser], { ...table, hardpoints: [shrunk] })).toEqual(
      [],
    );
    expect(v.checkLoadout([laser], { ...table, hardpoints: [] })).toContain(
      'missing:l',
    );
    expect(v.checkLoadout([laser])).toEqual([]);
  });

  it('separates floating weapon and empty-cover contact from another pose group', () => {
    const strut = box(G.Lower, [-3, 10, 12], [3, 1, 2]);
    const floating = {
      ...seat('high', [-3, 9.8, 12]),
      emptyCover: { width: 2, height: 1, depth: 1 },
    };
    const v = createGalleryVerifier(
      [...body, strut],
      { ...table, hardpoints: [floating] },
      MountLevel.Board,
      TONNAGE,
    );
    const errors = v.checkLoadout([laser]);
    expect(errors).toEqual(
      expect.arrayContaining(['floating:high[0]', 'cross-group:high']),
    );
    expect(v.checkLoadout([])).toContain('cover:high');
  });

  it('detects an obstruction beyond the muzzle even when the gun touches only the correct armor', () => {
    const wall = box(G.Upper, [-3, 16, 12], [4, 1, 4]);
    const v = createGalleryVerifier(
      [...body, wall],
      table,
      MountLevel.Board,
      TONNAGE,
    );
    expect(v.checkLoadout([laser])).toContain('blocked:port[0]');
  });

  it.each([MountLevel.Board, MountLevel.Studio])(
    'checks each measured mouth at its own depth, without shooting between tubes at %s detail',
    (level) => {
      const check = (distance: number, x: number, y: number, z: number) => {
        const pieces = [-4, -2].map((at, i) => {
          const reach = i ? distance : 3;
          return box(
            G.Upper,
            [at, (reach - 0.2) / 2, 12],
            [0.6, reach + 0.2, 0.6],
          );
        });
        const mouths = [-4, -2].map((at, i) => ({
          origin: [at, i ? distance : 3, 12] as const,
          direction: IDENTITY_FRAME.forward,
          radius: 0.2,
        }));
        const wall = box(G.Upper, [x, y, z], [0.025, 0.025, 0.025]);
        const v = createGalleryVerifier(
          [...body, wall],
          table,
          level,
          TONNAGE,
          () => ({
            supports: [],
            weapons: [pieces],
            mouths,
          }),
        );
        return v.checkLoadout([laser]);
      };
      const blocked = ['blocked:port[0]'];
      expect(check(3, -3, 4, 12)).toEqual([]);
      expect(check(1, -2, 2, 12)).toEqual(blocked);
      for (const [dx, dz] of [
        [0.1, 0],
        [-0.1, 0],
        [0, 0.1],
        [0, -0.1],
      ]) {
        expect(check(1, -2 + dx, 2, 12 + dz)).toEqual(blocked);
        expect(check(1, -4 + dx, 4, 12 + dz)).toEqual(blocked);
      }
      expect(check(1, -4, 2, 12)).toEqual([]);
    },
  );

  it.each([MountLevel.Board, MountLevel.Studio])(
    'checks a rolled bracket at the actual child rim at %s detail',
    (level) => {
      const frame = {
        ...IDENTITY_FRAME,
        up: [Math.SQRT1_2, 0, Math.SQRT1_2] as const,
        scale: 0.8,
      };
      const turned: ISeatHardpoint = {
        ...seat(),
        weaponLayouts: [
          {
            slots: [
              {
                style: 'laser.s2',
                frame,
              },
            ],
          },
        ],
      };
      const errors: string[] = [];
      validateSeatGeometry({ ...turned }, turned.id, errors);
      expect(errors).toEqual([]);
      const mesh = seatHardware(turned, ['laser.s2'], level, SIZING).weapons[0];
      const [center, rim] = muzzleRays(
        mesh,
        composeFrames(turned.anchor.rest, frame),
      );
      const check = (x: number, z: number) => {
        const wall = box(G.Upper, [x, 15.8, z], [0.02, 0.5, 0.02]);
        const v = createGalleryVerifier(
          [...body, wall],
          { ...table, hardpoints: [turned] },
          level,
          TONNAGE,
        );
        return v.checkLoadout([laser]);
      };
      // An off-axis sample on the child rim is diagonal in the seat.
      expect(Math.abs(rim.origin.z - center.origin.z)).toBeGreaterThan(0.02);
      expect(check(rim.origin.x, rim.origin.z)).toEqual(['blocked:port[0]']);
      expect(check(rim.origin.x + 3, rim.origin.z)).toEqual([]);
    },
  );

  it('keeps the rear label, actual bore direction and requested facing in agreement', () => {
    const front = seat();
    const reversed = { ...front, facing: HardpointFacing.REAR };
    const v = createGalleryVerifier(
      body,
      { ...table, hardpoints: [reversed] },
      MountLevel.Board,
      TONNAGE,
    );
    expect(v.checkLoadout([{ ...laser, isRearMounted: true }])).toContain(
      'facing:l@port',
    );
    const correct = {
      ...reversed,
      anchor: {
        ...front.anchor,
        rest: {
          ...front.anchor.rest,
          origin: [-3, -3.8, 12] as const,
          forward: [0, -1, 0] as const,
        },
      },
    };
    expect(
      createGalleryVerifier(
        body,
        { ...table, hardpoints: [correct] },
        MountLevel.Board,
        TONNAGE,
      ).checkLoadout([{ ...laser, isRearMounted: true }]),
    ).toEqual([]);
  });

  it('never puts a second gun on a plain connection point', () => {
    const v = createGalleryVerifier(body, table, MountLevel.Board, TONNAGE);
    expect(
      v.checkLoadout([laser, { ...laser, instanceId: 'neighbor' }]),
    ).toEqual(['missing:neighbor']);
  });

  it('checks different seats against each other even if each passes alone', () => {
    const v = createGalleryVerifier(
      body,
      { ...table, hardpoints: [seat(), seat('other', [-2.7, -0.2, 12])] },
      MountLevel.Board,
      TONNAGE,
    );
    expect(v.checkLoadout([laser])).toEqual([]);
    expect(v.checkLoadout([laser, { ...laser, instanceId: 'other' }])).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^collision:.*port.*other/),
      ]),
    );
  });

  it('catches leg hardware meeting the torso only when it turns', () => {
    const rear = box(G.Upper, [0, -4, 4], [2, 2, 2]);
    const shin = {
      ...seat('shin', [0, -0.2, 4]),
      location: L.LEFT_LEG,
      section: S.LEFT_SHIN,
      group: G.Lower,
    };
    const v = createGalleryVerifier(
      [legs, rear],
      { ...table, hardpoints: [shin] },
      MountLevel.Board,
      TONNAGE,
    );
    const errors = v.checkLoadout([{ ...laser, location: L.LEFT_LEG }]);
    expect(errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/^twist:shin@-?3$/)]),
    );
    expect(errors).not.toContain('cross-group:shin');
  });

  it('tests upper weapons against the lower body during a turn even without a leg weapon', () => {
    const strut = box(G.Lower, [3, -4, 12], [2, 2, 2]);
    const v = createGalleryVerifier(
      [...body, strut],
      table,
      MountLevel.Board,
      TONNAGE,
    );
    expect(v.checkLoadout([laser])).toEqual(
      expect.arrayContaining([expect.stringMatching(/^twist:port@-?3$/)]),
    );
  });
});

describe('gallery seam winding', () => {
  const cut: ISectionCut = {
    section: S.LEFT_SHIN,
    group: G.Lower,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: [0, 0, 0.4], normal: [0, 0, -1] },
    bounds: { lo: [-2, -2, -2], hi: [2, 2, 2] },
    clipBounds: true,
  };
  const shell = box(G.Lower, [0, 0, 0], [2, 2, 2]);
  const open = { ...shell, indices: shell.indices.slice(6) };
  const copy = { ...open, material: M.Trim };
  const verify = (...mesh: IMiniatureSurface[]) =>
    createSectionGeometryCheck(mesh)(cut);
  const issue = ['cut-open:left-shin@6'];

  it('rejects two copies of the same uncapped opening across paint groups', () => {
    expect(verify(open)).toEqual(issue);
    expect(verify(open, copy)).toEqual(issue);
    const reversed = open.indices.slice().reverse();
    expect(
      verify({ ...open, indices: reversed }, { ...copy, indices: reversed }),
    ).toEqual(issue);
  });

  it('accepts separately capped duplicate layers and a reversed cavity wall', () => {
    expect(verify(shell, { ...shell, material: M.Trim })).toEqual([]);
    const inner = box(G.Lower, [0, 0, 0], [1, 1, 2], M.Trim);
    expect(
      verify(shell, { ...inner, indices: inner.indices.slice().reverse() }),
    ).toEqual([]);
  });

  // One pre-existing edge lies along the exact first half of the cut.
  const tangent: IMiniatureSurface = {
    group: G.Lower,
    material: M.Helmet,
    positions: new Float32Array([-1, 1, 0.4, -1, 0.4, 0.4, 0, 0, 0.8]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
  };
  const opposite = { ...tangent, indices: tangent.indices.slice().reverse() };

  it('discounts only the original signed defect at a coincident edge', () => {
    expect(verify(shell, tangent)).toEqual([]);
    expect(verify(open, tangent)).toEqual(issue);
    expect(verify(open, opposite)).toEqual(['cut-open:left-shin@5']);
    expect(verify(open, copy, opposite)).toEqual(issue);
  });

  it('counts a combined seam once without joining vertices on different cut planes', () => {
    const planeAt = (z: number): ISectionCut => ({
      ...cut,
      bounds: undefined,
      clipBounds: undefined,
      plane: { ...cut.plane, point: [0, 0, z] },
    });
    const extra = Array.from({ length: 31 }, (_, i) => planeAt(5 + i));
    const cuts = [planeAt(0.8), ...extra, cut, cut];
    expect(countOpenSeams([], [tangent], cuts)).toBe(1);
    expect(
      countOpenSeams(
        [],
        [tangent],
        [{ ...cut, mode: SectionCutMode.REMOVE_SHELLS }],
      ),
    ).toBe(0);
  });

  it('keeps identical opposing edges separate across pose groups in a cascade', () => {
    const after = [tangent, { ...opposite, group: G.Upper }];
    expect(countOpenSeams([], after, [cut, { ...cut, group: G.Upper }])).toBe(
      2,
    );
    expect(
      countOpenSeams([tangent], after, [cut, { ...cut, group: G.Upper }]),
    ).toBe(1);
  });
});

describe('a gun which takes the length of its twin', () => {
  const pair = [laser, { ...laser, instanceId: 'r', location: L.RIGHT_TORSO }];
  const twins = {
    ...table,
    sections: [...table.sections, S.RIGHT_TORSO],
    hardpoints: [
      seat(),
      {
        ...seat('stub', [3, -0.2, 12]),
        section: S.RIGHT_TORSO,
        location: L.RIGHT_TORSO,
        barrelFit: { width: 2, height: 2, front: 3 },
      },
    ],
  };
  // Thin enough for the table's length to reach through it.
  const wall = box(G.Upper, [-3, 4.2, 12], [2, 0.1, 2]);

  it.each([MountLevel.Board, MountLevel.Studio])(
    'is checked at the length it is drawn with at %s detail',
    (level) => {
      const check = (surfaces: readonly IMiniatureSurface[]) =>
        createGalleryVerifier(surfaces, twins, level, TONNAGE).checkLoadout(
          pair,
        );
      expect(check(body)).toEqual([]);
      expect(check([...body, wall])).toEqual(['blocked:port[0]']);
      // The same seat without its twin is another gun, not a stored result.
      const both = createGalleryVerifier(
        [...body, wall],
        twins,
        level,
        TONNAGE,
      );
      expect(both.checkLoadout(pair)).toEqual(['blocked:port[0]']);
      expect(both.checkLoadout([laser])).toEqual([]);
    },
  );

  it('is not taken for the gun of a mech of another weight', () => {
    const [plain] = twins.hardpoints;
    const styles = ['laser.s2'] as const;
    const [light, heavy] = [35, 100].map((tonnage) => ({ tonnage }));
    const [short, long] = [light, heavy]
      .map((s) => gunExtents(styles[0], MountLevel.Board, s).length)
      .sort((a, b) => a - b);
    // The shorter gun ends in front of the wall, the longer one behind it.
    const between = box(
      G.Upper,
      [-3, (short + long) / 2 - 0.5, 12],
      [2, 0.1, 2],
    );
    const clearance = () =>
      createClearanceCheck([...body, between], MountLevel.Board, SIZING);
    const alone = (sizing: IGunSizing) =>
      clearance().inspect({ seat: plain, styles, sizing }).issues;
    expect(alone(light)).not.toEqual(alone(heavy));
    const { inspect } = clearance();
    for (const sizing of [heavy, light])
      expect(inspect({ seat: plain, styles, sizing }).issues).toEqual(
        alone(sizing),
      );
  });

  it('is the same gun for the damage probes and on the damaged mech', () => {
    // The probe of a right torso is a PPC, that of a left one a launcher.
    const [plain, stub] = twins.hardpoints;
    const { section, location } = stub;
    const near = {
      ...twins,
      hardpoints: [{ ...plain, section, location }, stub],
    };
    const verify = createGalleryVerifier(body, near, MountLevel.Board, TONNAGE);
    expect(verify.checkSections()).not.toContain('probe-hardware');
  });
});

describe('gallery section verification', () => {
  const mixed = {
    ...table,
    hardpoints: [
      {
        ...seat('barrel', [-3, -0.2, 11]),
        barrelFit: { width: 2, height: 2, front: 5 },
      },
      {
        ...seat('pod', [-3, -0.2, 14]),
        podFace: { width: 3, height: 2, front: 0.2 },
        emptyCover: { width: 3, height: 2, depth: 1 },
      },
    ],
  };

  it('tracks identical probes by their intact sockets when the launcher is preferred over the first seat', () => {
    expect(
      createGalleryVerifier(
        body,
        mixed,
        MountLevel.Board,
        TONNAGE,
      ).checkSections(),
    ).toEqual([]);
  });

  it('probes each ordinary seat of a body whose seats have crowding limits', () => {
    const [port, pod] = mixed.hardpoints as ISeatHardpoint[];
    const crowded = {
      ...mixed,
      hardpoints: [
        port,
        { ...pod, crowded: [{ with: port.id, width: 0.01, height: 0.01 }] },
        {
          ...seat('port-extra-1', [-3, -0.2, 10]),
          extraPoint: { width: 100, height: 100, length: 100 },
        },
      ],
    };
    expect(
      createGalleryVerifier(
        body,
        crowded,
        MountLevel.Board,
        TONNAGE,
      ).checkSections(),
    ).toEqual([]);
  });

  it('uses the selected receiver and backing for intact and surviving section probes', () => {
    const mount: typeof seatHardware = (hp, styles, level) => {
      const hardware = seatHardware(hp, styles, level, SIZING);
      const plate = box(G.Upper, [-3, -0.1, 12], [1, 0.5, 1]);
      return { ...hardware, supports: [...hardware.supports, plate] };
    };
    const verify = createGalleryVerifier(
      body,
      table,
      MountLevel.Board,
      TONNAGE,
      mount,
    );
    expect(verify.checkLoadout([laser])).toEqual([]);
    expect(verify.checkSections()).toEqual([]);
  });

  it('detects a moved surviving weapon with unchanged labels and triangle count', () => {
    const actual = jest.requireActual<
      typeof import('@/components/gameplay/miniatureAssets/assembleCustomMount')
    >('@/components/gameplay/miniatureAssets/assembleCustomMount');
    const spy = jest
      .mocked(assembleCustomMount)
      .mockImplementation((input, hardware) => {
        const result = actual.assembleCustomMount(input, hardware);
        if (input.omittedSections?.[0] !== S.LEFT_UPPER_ARM) return result;
        const [first, ...rest] = result.surfaces;
        const positions = first.positions.slice();
        positions[0] += 0.5;
        return { ...result, surfaces: [{ ...first, positions }, ...rest] };
      });
    try {
      expect(
        createGalleryVerifier(
          body,
          table,
          MountLevel.Board,
          TONNAGE,
        ).checkSections(),
      ).toEqual(['cut-hardware:left-upper-arm']);
    } finally {
      spy.mockImplementation(actual.assembleCustomMount);
    }
  });

  it('detects identical probes jumping between surviving seats even when triangle counts still match', () => {
    const actual = jest.requireActual<
      typeof import('@/components/gameplay/miniatureAssets/assembleCustomMount')
    >('@/components/gameplay/miniatureAssets/assembleCustomMount');
    const spy = jest.mocked(assembleCustomMount).mockImplementation((input) => {
      const result = actual.assembleCustomMount(input);
      if (
        !input.omittedSections?.includes(S.LEFT_UPPER_ARM) ||
        result.placements.length !== 2
      )
        return result;
      return {
        ...result,
        placements: result.placements.map((p, i) => ({
          ...p,
          instanceId: result.placements[1 - i].instanceId,
        })),
      };
    });
    try {
      expect(
        createGalleryVerifier(
          body,
          mixed,
          MountLevel.Board,
          TONNAGE,
        ).checkSections(),
      ).toContain('cut-hardware:left-upper-arm');
    } finally {
      spy.mockImplementation(actual.assembleCustomMount);
    }
  });

  it.each(['duplicate', 'wrong seat', 'style', 'section', 'missing'])(
    'rejects an invalid intact probe assignment (%s)',
    (kind) => {
      const actual = jest.requireActual<
        typeof import('@/components/gameplay/miniatureAssets/assembleCustomMount')
      >('@/components/gameplay/miniatureAssets/assembleCustomMount');
      const spy = jest
        .mocked(assembleCustomMount)
        .mockImplementation((input) => {
          const result = actual.assembleCustomMount(input);
          if (input.omittedSections?.length) return result;
          const [a, b] = result.placements;
          if (kind === 'missing') return { ...result, placements: [a] };
          const altered = {
            ...b,
            ...(kind === 'duplicate' ? { instanceId: a.instanceId } : {}),
            ...(kind === 'wrong seat' ? { hardpointId: a.hardpointId } : {}),
            ...(kind === 'style' ? { style: 'bad' as typeof b.style } : {}),
            ...(kind === 'section' ? { section: S.HEAD } : {}),
          };
          return { ...result, placements: [a, altered] };
        });
      try {
        expect(
          createGalleryVerifier(
            body,
            mixed,
            MountLevel.Board,
            TONNAGE,
          ).checkSections(),
        ).toContain('probe-hardware');
      } finally {
        spy.mockImplementation(actual.assembleCustomMount);
      }
    },
  );

  it('audits the retained cascade even when each of its individual cuts closed', () => {
    const actual = jest.requireActual<typeof import('../gallery/verifySeams')>(
      '../gallery/verifySeams',
    );
    const inspect = jest
      .mocked(countOpenSeams)
      .mockImplementation((before, after, cuts) => {
        if (
          cuts.includes(arm) &&
          cuts.includes(torso) &&
          before === body &&
          after !== body
        )
          return 19;
        return actual.countOpenSeams(before, after, cuts);
      });
    try {
      expect(
        createGalleryVerifier(
          body,
          table,
          MountLevel.Board,
          TONNAGE,
        ).checkSections(),
      ).toContain('cut-cascade-open:left-torso@19');
    } finally {
      inspect.mockImplementation(actual.countOpenSeams);
    }
  });
  const verify = (sectionCuts: ISectionCut[], surfaces = body) =>
    createGalleryVerifier(
      surfaces,
      { ...table, sectionCuts },
      MountLevel.Board,
      TONNAGE,
    ).checkSections();

  it('shares cut checks across retries, never across changed planes or meshes', () => {
    const check = createSectionGeometryCheck(body);
    const missed = {
      ...arm,
      plane: { ...arm.plane, point: [-9, 0, 0] as const },
    };
    const miss = check(missed);
    expect(miss).toEqual(['cut-empty:left-upper-arm']);
    expect(createSectionGeometryCheck(body)(missed)).toBe(miss);
    expect(check(arm)).toEqual([]);
    expect(createSectionGeometryCheck([legs])(arm)).toContain(
      'cut-empty:left-upper-arm',
    );
    const verifier = createGalleryVerifier(
      body,
      table,
      MountLevel.Board,
      TONNAGE,
    );
    expect(verifier.checkSections()).toEqual([]);
    expect(
      verifier.checkSections({ ...table, sectionCuts: [missed, torso] }),
    ).toEqual(miss);
  });

  it('requires explicit section planes and refuses empty or destructive cuts', () => {
    expect(verify([])).toContain('cuts:missing');
    expect(verify([arm])).toEqual(['cut-missing:left-torso']);
    expect(verify([arm, torso])).toEqual([]);
    expect(
      verify([{ ...arm, plane: { ...arm.plane, point: [-9, 0, 0] } }]),
    ).toContain('cut-empty:left-upper-arm');
    expect(
      verify([{ ...arm, plane: { ...arm.plane, point: [9, 0, 0] } }]),
    ).toContain('cut-erased:left-upper-arm');
  });

  it('catches a surviving torso weapon whose only support leaves with the arm', () => {
    const verifier = createGalleryVerifier(
      body,
      table,
      MountLevel.Board,
      TONNAGE,
    );
    const misplaced = seat('flank', [-6.4, -0.2, 12]);
    const moved = { ...table, hardpoints: [misplaced] };
    expect(verifier.checkLoadout([laser], moved)).toEqual([]);
    expect(verifier.checkSections(moved)).toEqual([
      'cut-support:left-upper-arm@flank',
    ]);
    expect(verifier.checkSections()).toEqual([]);
  });

  it('checks the second attachment of a pair on the final table', () => {
    const verifier = createGalleryVerifier(
      body,
      table,
      MountLevel.Board,
      TONNAGE,
    );
    const paired = {
      ...table,
      hardpoints: [seat(), seat('flank', [-6.4, -0.2, 12])],
    };
    expect(verifier.checkSections(paired)).toEqual([
      'cut-support:left-upper-arm@flank',
    ]);
    expect(
      verifier.checkSections({
        ...paired,
        hardpoints: [seat(), seat('loose', [3, 14, 12])],
      }),
    ).toEqual(['probe-support:loose']);
  });

  it('keeps each surviving probe on its original seat when a rear-arm gun is lost', () => {
    const forearm: ISectionCut = {
      ...arm,
      section: S.LEFT_FOREARM,
      plane: { ...arm.plane, point: [-5.5, 0, 0] },
    };
    const front = {
      ...seat('upper', [-4.6, -0.2, 12]),
      location: L.LEFT_ARM,
      section: S.LEFT_UPPER_ARM,
    };
    const rear = {
      ...front,
      id: 'distal',
      section: S.LEFT_FOREARM,
      facing: HardpointFacing.REAR,
      anchor: {
        ...front.anchor,
        seatId: 'distal',
        rest: {
          ...front.anchor.rest,
          origin: [-6.4, -3.8, 12] as const,
          forward: [0, -1, 0] as const,
        },
      },
    };
    const equipped = {
      ...table,
      hardpoints: [front, rear],
      sections: [...table.sections, S.LEFT_FOREARM],
      sectionCuts: [arm, torso, forearm],
    };
    const verifier = createGalleryVerifier(
      body,
      equipped,
      MountLevel.Board,
      TONNAGE,
    );
    expect(verifier.checkSections()).toEqual([]);
    const sameFacing = {
      ...equipped,
      hardpoints: [
        {
          ...seat('distal', [-6.4, -0.2, 12]),
          location: L.LEFT_ARM,
          section: S.LEFT_FOREARM,
        },
        front,
      ],
    };
    expect(verifier.checkSections(sameFacing)).toEqual([]);
  });

  it('checks the combined omission when two individually safe cuts erase the whole group', () => {
    const opposing: ISectionCut = {
      ...arm,
      plane: { point: [-3, 0, 0], normal: [1, 0, 0] },
    };
    expect(verify([opposing, torso])).toContain('cut-erased:left-torso');
  });

  it('reports missing distal cuts separately, skipping absent hands and attached shoulder joints', () => {
    const sections = [
      ...table.sections,
      S.LEFT_SHOULDER,
      S.LEFT_FOREARM,
      S.LEFT_THIGH,
      S.LEFT_SHIN,
      S.LEFT_FOOT,
    ];
    expect(
      createGalleryVerifier(
        body,
        { ...table, sections },
        MountLevel.Board,
        TONNAGE,
      ).checkSections(),
    ).toEqual([
      'cut-missing:left-forearm',
      'cut-missing:left-thigh',
      'cut-missing:left-shin',
      'cut-missing:left-foot',
    ]);
  });

  it('accounts for each missing non-biped limb even when all cut data is absent', () => {
    const config = {
      ...table,
      configuration: MechConfiguration.QUADVEE,
      sections: [
        S.PELVIS,
        S.CENTER_TORSO,
        S.REAR_LEFT_THIGH,
        S.REAR_LEFT_SHIN,
        S.REAR_LEFT_FOOT,
      ],
      sectionCuts: [],
    };
    expect(
      createGalleryVerifier(
        body,
        config,
        MountLevel.Board,
        TONNAGE,
      ).checkSections(),
    ).toEqual([
      'cuts:missing',
      'cut-missing:rear-left-thigh',
      'cut-missing:rear-left-shin',
      'cut-missing:rear-left-foot',
    ]);
  });

  it('rejects a shoulder cut through the visor but allows legitimate head loss', () => {
    const throughVisor = {
      ...arm,
      plane: { ...arm.plane, point: [0, 0, 0] as const },
    };
    expect(verify([throughVisor])).toContain('cut-visor:left-upper-arm');
    expect(
      verify([
        arm,
        torso,
        {
          ...arm,
          section: S.HEAD,
          plane: { normal: [0, 0, 1], point: [0, 0, 14] },
        },
      ]),
    ).toEqual([]);
  });

  it('requires the actual motion group and permits a rigid body to use lower-group cuts', () => {
    const lowerCuts = [arm, torso].map((cut) => ({ ...cut, group: G.Lower }));
    expect(verify(lowerCuts)).toContain('cut-group:left-upper-arm');
    const rigidBody = body.map((s) => ({ ...s, group: G.Lower }));
    const rigidTable = {
      ...table,
      source: ChassisSource.GALLERY_CANDIDATE,
      rigid: true as const,
      sectionCuts: lowerCuts,
      hardpoints: [{ ...seat(), group: G.Lower }],
    };
    expect(
      createGalleryVerifier(
        rigidBody,
        rigidTable,
        MountLevel.Board,
        TONNAGE,
      ).checkSections(),
    ).toEqual([]);
  });

  it('requires physical evidence before removing upper armor with a thigh', () => {
    const thigh: ISectionCut = {
      section: S.LEFT_THIGH,
      group: G.Lower,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [-2, 0, 0], normal: [-1, 0, 0] },
    };
    const detail: ISectionCut = {
      ...thigh,
      group: G.Upper,
      mode: SectionCutMode.REMOVE_SHELLS,
      bounds: { lo: [-4, -2, 11], hi: [-2, 2, 13] },
      plane: { point: [-3, 0, 13], normal: [0, 0, -1] },
    };
    const candidate = {
      ...table,
      source: ChassisSource.GALLERY_CANDIDATE,
      sections: [S.PELVIS, S.CENTER_TORSO, S.LEFT_THIGH],
      sectionCuts: [thigh, detail],
      hardpoints: [],
    };
    // The shell is attached to the chest, far above the lower limb.
    const armor = box(G.Upper, [-3, 0, 12], [1, 1, 1]);
    const issues = createGalleryVerifier(
      [...body, armor],
      candidate,
      MountLevel.Board,
      TONNAGE,
    ).checkSections();
    expect(issues).toEqual(['cut-ownership:left-thigh']);
  });

  it('checks the side wall of a bounded cut even if the main plane misses the body', () => {
    const sideWall: ISectionCut = {
      ...arm,
      clipBounds: true,
      plane: { ...arm.plane, point: [9, 0, 0] },
      bounds: { lo: [-20, -20, -20], hi: [-4, 20, 20] },
    };
    const shell = box(G.Upper, [-4, 4, 10], [3, 2, 2]);
    expect(verify([sideWall, torso], [...body, shell])).toEqual([]);
    const incomplete = { ...shell, indices: shell.indices.slice(0, -6) };
    expect(verify([sideWall, torso], [...body, incomplete])).toEqual([
      expect.stringMatching(/^cut-open:left-upper-arm@/),
    ]);
  });

  it('reports fresh open seams even when another loop of the same cut was capped', () => {
    const shell = box(G.Upper, [-4, 4, 10], [3, 2, 2]);
    const incomplete = { ...shell, indices: shell.indices.slice(0, -6) };
    expect(verify([arm], [...body, incomplete])).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^cut-open:left-upper-arm@/),
      ]),
    );
    const distant = box(G.Upper, [4, 4, 10], [3, 2, 2]);
    expect(
      verify(
        [arm, torso],
        [...body, { ...distant, indices: distant.indices.slice(0, -6) }],
      ),
    ).toEqual([]);
    // A pre-existing open edge directly on the plane must also cancel.
    const tangent = box(G.Upper, [-3, 5, 10], [2, 1, 1]);
    const existing = { ...tangent, indices: tangent.indices.slice(0, -6) };
    expect(verify([arm], [...body, existing])).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/^cut-open:/)]),
    );
  });
});
