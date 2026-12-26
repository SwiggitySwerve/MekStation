/**
 * Tests for hardpoint table validation and omission predicates.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

import { IDENTITY_FRAME, type IFrame } from '../frames';
import {
  createHardpointRegistry,
  proceduralHardpointTable,
} from '../hardpointRegistry';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  SeatRole,
  SectionCutMode,
  hardpointOmitted,
  hardpointTableErrors,
  isChassisHardpointTable,
  type IChassisHardpointTable,
  type IHardpoint,
} from '../hardpoints';
import {
  SECTION_TREE,
  SectionId,
  omittedSectionsForLocations,
  sectionTreeForConfiguration,
} from '../sectionHierarchy';

function validPreparedTable(): IChassisHardpointTable {
  const seatFrame: IFrame = {
    origin: [13.2, 2.4, 29.2],
    forward: [0, 1, 0],
    up: [0, 0, 1],
    scale: 1.5,
  };
  return {
    version: 1,
    chassisId: 'wasp-wsp-1l',
    source: ChassisSource.PREPARED_BODY,
    configuration: MechConfiguration.BIPED,
    sections: SECTION_TREE.map((n) => n.id),
    joints: [
      {
        section: SectionId.LEFT_SHOULDER,
        parent: SectionId.LEFT_TORSO,
        rest: IDENTITY_FRAME,
      },
    ],
    hardpoints: [
      {
        id: 'right-elbow',
        section: SectionId.RIGHT_FOREARM,
        location: MechLocation.RIGHT_ARM,
        facing: HardpointFacing.FRONT,
        group: MechPartGroup.Upper,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: 'right-elbow',
          rest: seatFrame,
        },
        allowed: ['laser.s2'],
      },
      {
        id: 'left-shin',
        section: SectionId.LEFT_SHIN,
        location: MechLocation.LEFT_LEG,
        facing: HardpointFacing.FRONT,
        group: MechPartGroup.Lower,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: 'left-shin',
          rest: IDENTITY_FRAME,
        },
      },
    ],
  };
}

describe('hardpoints', () => {
  it('validates offline candidates without making them selectable or shadowing approved tables', () => {
    const approved = validPreparedTable();
    const candidate = { ...approved, source: ChassisSource.GALLERY_CANDIDATE };
    expect(hardpointTableErrors(candidate)).toEqual([]);
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    try {
      const only = createHardpointRegistry([candidate]);
      expect(only.chassisIds).toEqual([]);
      expect(only.dropped[0].reason).toMatch(/candidate/i);
      const together = createHardpointRegistry([candidate, approved]);
      expect(together.table(approved.chassisId)).toBe(approved);
      expect(together.dropped).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });

  it.each([
    [{}, true],
    [{ board: [14, 2, 0] }, true],
    [{ board: [14, 2] }, false],
    [{ studio: [14, 2, Infinity] }, false],
    [{ far: [14, 2, 0] }, false],
    ['14, 2, 0', false],
  ])('takes %j as the origins of a seat: %s', (origins, valid) => {
    const table = validPreparedTable();
    const [seat, ...rest] = table.hardpoints;
    const errors = hardpointTableErrors({
      ...table,
      hardpoints: [{ ...seat, anchor: { ...seat.anchor, origins } }, ...rest],
    });
    expect(errors).toEqual(valid ? [] : [expect.stringMatching(/origins/)]);
  });

  it.each([
    [{ points: [0, 1, 0, 1, 1, 0, 0, 1, 1], triangles: [0, 1, 2] }, true],
    [{ points: [0, 1, 0, 1, 1, 0, 0, 1], triangles: [0, 1, 2] }, false],
    [{ points: [0, 1, 0, 1, 1, 0, 0, 1, NaN], triangles: [0, 1, 2] }, false],
    [{ points: [0, 1, 0, 1, 1, 0, 0, 1, 1], triangles: [0, 1, 3] }, false],
    [{ points: [0, 1, 0, 1, 1, 0, 0, 1, 1], triangles: [0, 1] }, false],
    [{ points: [], triangles: [] }, false],
    [{ points: [0, 1, 0], triangles: [0, 0, 0] }, false],
    // A sliver beside a real triangle, as sculpted faces have them.
    [
      {
        points: [0, 1, 0, 1, 1, 0, 0, 1, 1, 2, 1, 0],
        triangles: [0, 1, 2, 0, 1, 3],
      },
      true,
    ],
  ])('takes %j as a cover plate: %s', (coverPlate, valid) => {
    const table = validPreparedTable();
    const [seat, ...rest] = table.hardpoints;
    const errors = hardpointTableErrors({
      ...table,
      hardpoints: [{ ...seat, coverPlate }, ...rest],
    });
    expect(errors).toEqual(valid ? [] : [expect.stringMatching(/coverPlate/)]);
  });

  it('rejects inconsistent cut groups even when no seat uses the affected section', () => {
    const base = {
      ...validPreparedTable(),
      source: ChassisSource.GALLERY_CANDIDATE,
      hardpoints: [],
    };
    const cut = {
      section: SectionId.LEFT_SHIN,
      group: MechPartGroup.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [0, 0, 2], normal: [0, 0, 1] },
    };
    const head = { ...cut, section: SectionId.HEAD };
    expect(isChassisHardpointTable({ ...base, sectionCuts: [cut] })).toBe(
      false,
    );
    expect(
      isChassisHardpointTable({
        ...base,
        sectionCuts: [head, { ...head, group: MechPartGroup.Lower }],
      }),
    ).toBe(false);
    expect(
      isChassisHardpointTable({
        ...base,
        sectionCuts: [head, { ...cut, group: MechPartGroup.Lower }],
      }),
    ).toBe(true);
  });
  it.each([SectionId.LEFT_THIGH, SectionId.RIGHT_THIGH])(
    'requires a same-side lower primary for a bounded upper fragment of %s',
    (section) => {
      const base = {
        ...validPreparedTable(),
        source: ChassisSource.GALLERY_CANDIDATE,
      };
      const x = section === SectionId.LEFT_THIGH ? -4 : 4;
      const primary = {
        section,
        group: MechPartGroup.Lower,
        mode: SectionCutMode.CLIP_AND_CAP,
        plane: { point: [x, 0, 9], normal: [0, 0, -1] },
      };
      const detail = {
        ...primary,
        group: MechPartGroup.Upper,
        mode: SectionCutMode.REMOVE_SHELLS,
        bounds: { lo: [x - 1, -1, 8], hi: [x + 1, 1, 9] },
      };
      const candidate = { ...base, sectionCuts: [detail, primary] };
      expect(hardpointTableErrors(candidate)).toEqual([]);
      expect(isChassisHardpointTable({ ...candidate, rigid: true })).toBe(
        false,
      );
      for (const sectionCuts of [
        [detail],
        [detail, { ...primary, section: SectionId.LEFT_SHIN }],
        [detail, { ...primary, group: MechPartGroup.Upper }],
        [null, detail],
        ...[
          { bounds: undefined },
          { bounds: { lo: [-10, -1, 8], hi: [10, 1, 9] } },
          { bounds: { lo: [-x - 1, -1, 8], hi: [-x + 1, 1, 9] } },
          { bounds: { lo: [], hi: null } },
          { plane: null },
          { plane: { ...detail.plane, normal: [0, 0, 1] } },
          { plane: { ...detail.plane, point: [x, 0, 8] } },
          { mode: SectionCutMode.CLIP_AND_CAP },
        ].map((change) => [primary, { ...detail, ...change }]),
      ])
        expect(isChassisHardpointTable({ ...base, sectionCuts })).toBe(false);
      for (const [configuration, other] of [
        [MechConfiguration.QUAD, SectionId.FRONT_LEFT_THIGH],
        [MechConfiguration.TRIPOD, section],
        [MechConfiguration.BIPED, SectionId.LEFT_SHIN],
      ] as const) {
        expect(
          isChassisHardpointTable({
            ...base,
            configuration,
            joints: [],
            hardpoints: [],
            sections: sectionTreeForConfiguration(configuration).map(
              (n) => n.id,
            ),
            sectionCuts: [detail, primary].map((cut) => ({
              ...cut,
              section: other,
            })),
          }),
        ).toBe(false);
      }
      expect(
        isChassisHardpointTable({
          ...candidate,
          hardpoints: [{ ...base.hardpoints[1], group: MechPartGroup.Upper }],
        }),
      ).toBe(false);
    },
  );

  it.each([
    [SectionId.LEFT_TORSO, -1],
    [SectionId.RIGHT_TORSO, 1],
  ] as const)(
    'lets %s trim the lower waist band only through its own upper wall',
    (section, sign) => {
      const base = {
        ...validPreparedTable(),
        source: ChassisSource.GALLERY_CANDIDATE,
        hardpoints: [],
      };
      // A leaning wall: x = sign * (4 + (z - 30) / 10).
      const wall = {
        section,
        group: MechPartGroup.Upper,
        mode: SectionCutMode.CLIP_AND_CAP,
        plane: { point: [sign * 4, 0, 30], normal: [sign, 0, -0.1] },
      };
      const trim = {
        section,
        group: MechPartGroup.Lower,
        mode: SectionCutMode.CLIP_AND_CAP,
        clipBounds: true,
        plane: { point: [sign * 4.1, 2, 31], normal: [sign, 0, 0] },
        bounds: { lo: [-12, -8, 28.5], hi: [12, 8, 32] },
      };
      expect(
        hardpointTableErrors({ ...base, sectionCuts: [wall, trim] }),
      ).toEqual([]);
      expect(
        isChassisHardpointTable({ ...base, sectionCuts: [trim, wall] }),
      ).toBe(true);
      // A wall and trim that both face inward are allowed too.
      const inward = { ...trim.plane, normal: [-sign, 0, 0] };
      expect(
        hardpointTableErrors({
          ...base,
          sectionCuts: [
            { ...wall, plane: inward },
            { ...trim, plane: inward },
          ],
        }),
      ).toEqual([]);
      for (const sectionCuts of [
        [trim],
        [wall, { ...trim, section: SectionId.CENTER_TORSO }],
        [{ ...wall, section: SectionId.CENTER_TORSO }, trim],
        [{ ...wall, group: MechPartGroup.Lower }, trim],
        [{ ...wall, mode: SectionCutMode.REMOVE_SHELLS }, trim],
        [null, trim],
        ...[
          { clipBounds: false },
          { clipBounds: undefined },
          { mode: SectionCutMode.REMOVE_SHELLS },
          { bounds: undefined },
          { bounds: { lo: [-12, -8, 32], hi: [12, 8, 28.5] } },
          { plane: null },
          { plane: { ...trim.plane, point: [sign * 4.2, 2, 31] } },
          { plane: { ...trim.plane, point: [sign * 4.101, 2, 31] } },
          { plane: { ...trim.plane, normal: [-sign, 0, 0] } },
          { plane: { ...trim.plane, normal: [sign, 0, -0.1] } },
          { plane: { ...trim.plane, normal: [sign, 0.1, 0] } },
        ].map((change) => [wall, { ...trim, ...change }]),
      ])
        expect(isChassisHardpointTable({ ...base, sectionCuts })).toBe(false);
      expect(
        isChassisHardpointTable({
          ...base,
          rigid: true,
          sectionCuts: [wall, trim],
        }),
      ).toBe(false);
    },
  );

  it.each([
    [SectionId.LEFT_TORSO, -1, SectionId.RIGHT_TORSO],
    [SectionId.RIGHT_TORSO, 1, SectionId.LEFT_TORSO],
  ] as const)(
    'lets %s trim the waist on a level plane only outboard of an upright wall',
    (section, sign, other) => {
      const base = {
        ...validPreparedTable(),
        source: ChassisSource.GALLERY_CANDIDATE,
        hardpoints: [],
      };
      const wall = {
        section,
        group: MechPartGroup.Upper,
        mode: SectionCutMode.CLIP_AND_CAP,
        plane: { point: [sign * 4, 0, 30], normal: [sign, 0, 0] },
      };
      // A box on this torso's side, ending at x = inner.
      const box = (inner: number) => ({
        lo: [sign < 0 ? -12 : inner, -8, 0],
        hi: [sign < 0 ? inner : 12, 8, 32],
      });
      const trim = {
        section,
        group: MechPartGroup.Lower,
        mode: SectionCutMode.CLIP_AND_CAP,
        clipBounds: true,
        plane: { point: [sign * 4, 2, 28], normal: [0, 0, 1] },
        bounds: box(sign * 4),
      };
      for (const sectionCuts of [
        [wall, trim],
        [trim, wall],
      ])
        expect(hardpointTableErrors({ ...base, sectionCuts })).toEqual([]);

      const at = (x: number) => ({ ...trim.plane, point: [x, 2, 28] });
      const facing = (normal: readonly number[]) => ({
        plane: { ...trim.plane, normal },
      });
      // Each wall still passes through the trim's plane point.
      const walled = (normal: readonly number[]) => ({
        ...wall,
        plane: { point: trim.plane.point, normal },
      });
      for (const sectionCuts of [
        ...[
          // Across the wall.
          { bounds: box(sign * 3.5) },
          { bounds: { lo: [-12, -8, 0], hi: [12, 8, 32] } },
          // Short of the wall.
          { bounds: box(sign * 4.5) },
          { bounds: box(sign * 4.001) },
          // The plane point alone, then with the box face, off the wall.
          { plane: at(sign * 4.1) },
          { plane: at(sign * 4.1), bounds: box(sign * 4.1) },
          { plane: at(sign * 3.9), bounds: box(sign * 3.9) },
          { plane: at(sign * 4.001), bounds: box(sign * 4.001) },
          facing([0, 0, -1]),
          facing([0, 0, 0.5]),
          facing([0, 0.5, 0.866]),
          facing([0, 0.1, 1]),
          facing([0.1, 0, 1]),
          facing([sign, 0, 1]),
          { clipBounds: false },
          { clipBounds: undefined },
          { bounds: undefined },
        ].map((change) => [wall, { ...trim, ...change }]),
        // A leaning, turned or inward wall meets the inner face in a line
        // or looks the wrong way.
        [walled([sign, 0, -0.1]), trim],
        [walled([sign, 0.1, 0]), trim],
        [walled([-sign, 0, 0]), trim],
        [{ ...wall, section: other }, trim],
        [trim],
      ])
        expect(hardpointTableErrors({ ...base, sectionCuts })).toContainEqual(
          expect.stringContaining('wrong motion group for ' + section),
        );
      expect(
        isChassisHardpointTable({
          ...base,
          rigid: true,
          sectionCuts: [wall, trim],
        }),
      ).toBe(false);
    },
  );

  it.each([
    [
      MechConfiguration.QUAD,
      MechLocation.FRONT_LEFT_LEG,
      SectionId.FRONT_LEFT_SHIN,
    ],
    [
      MechConfiguration.QUADVEE,
      MechLocation.REAR_RIGHT_LEG,
      SectionId.REAR_RIGHT_SHIN,
    ],
    [MechConfiguration.TRIPOD, MechLocation.CENTER_LEG, SectionId.CENTER_SHIN],
  ] as const)(
    'requires a physical, lower-group seat in a %s candidate',
    (configuration, location, section) => {
      const base = validPreparedTable();
      const seat = { ...base.hardpoints[1], location, section };
      const table: IChassisHardpointTable = {
        ...base,
        source: ChassisSource.GALLERY_CANDIDATE,
        configuration,
        sections: sectionTreeForConfiguration(configuration).map((n) => n.id),
        hardpoints: [seat],
        joints: [],
      };
      expect(hardpointTableErrors(table)).toEqual([]);
      expect(
        hardpointOmitted(
          seat,
          omittedSectionsForLocations([location], configuration),
        ),
      ).toBe(true);
      for (const invalid of [
        { source: ChassisSource.PREPARED_BODY },
        { configuration: MechConfiguration.LAM },
        { configuration: MechConfiguration.BIPED },
        { sections: table.sections.filter((s) => s !== section) },
        { hardpoints: [{ ...seat, group: MechPartGroup.Upper }] },
        { hardpoints: [{ ...seat, section: SectionId.HEAD }] },
        {
          hardpoints: [
            { ...seat, anchor: { kind: HardpointAnchorKind.PROCEDURAL } },
          ],
        },
        {
          hardpoints: [
            { ...seat, anchor: { ...seat.anchor, seatId: 'different' } },
          ],
        },
        {
          sectionCuts: [
            {
              section:
                configuration === MechConfiguration.TRIPOD
                  ? SectionId.FRONT_LEFT_FOOT
                  : SectionId.RIGHT_FOOT,
              group: MechPartGroup.Lower,
              mode: SectionCutMode.CLIP_AND_CAP,
              plane: { point: [0, 0, 0], normal: [0, 0, 1] },
            },
          ],
        },
      ])
        expect(isChassisHardpointTable({ ...table, ...invalid })).toBe(false);
    },
  );

  it('only clips sidewalls for bounded gallery clip-and-cap cuts', () => {
    const base = validPreparedTable();
    const cut = {
      section: SectionId.LEFT_TORSO,
      group: MechPartGroup.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [-3.5, 0, 0], normal: [-1, 0, 0] },
      bounds: { lo: [-10, -8, 28], hi: [0, 8, 46] },
      clipBounds: true,
    } as const;
    const candidate: IChassisHardpointTable = {
      ...base,
      source: ChassisSource.GALLERY_CANDIDATE,
      sectionCuts: [cut],
    };
    expect(hardpointTableErrors(candidate)).toEqual([]);
    // A prepared table may cap head and side-torso cuts only.
    expect(
      isChassisHardpointTable({
        ...base,
        sectionCuts: [{ ...cut, section: SectionId.CENTER_TORSO }],
      }),
    ).toBe(false);
    for (const invalid of [
      { clipBounds: 'yes' },
      { clipBounds: null },
      { bounds: undefined },
      { mode: SectionCutMode.REMOVE_SHELLS },
    ])
      expect(
        isChassisHardpointTable({
          ...candidate,
          sectionCuts: [{ ...cut, ...invalid }],
        }),
      ).toBe(false);
    expect(
      isChassisHardpointTable({
        ...candidate,
        sectionCuts: [{ ...cut, bounds: undefined, clipBounds: false }],
      }),
    ).toBe(true);
  });

  // The prepared Catapult C1 needs capped box walls. Its head cut stops above
  // the CT chin collars, so the canopy rim lies on the box floor, and its
  // side-torso walls end on a floor above the hips.
  const preparedCut = {
    group: MechPartGroup.Upper,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: [0, 12.5, 29], normal: [0, 1, 0] },
    bounds: { lo: [-5.5, 12, 28.5], hi: [5.5, 21.5, 37.5] },
    clipBounds: true,
  } as const;
  const preparedCutErrors = (cut: Record<string, unknown>) =>
    hardpointTableErrors({ ...validPreparedTable(), sectionCuts: [cut] });
  const NO_CAP = [
    'SectionCut[0]: clipBounds requires a bounded upper clip-and-cap head or side-torso cut',
  ];

  it.each([SectionId.HEAD, SectionId.LEFT_TORSO, SectionId.RIGHT_TORSO])(
    'lets a prepared table cap its bounded upper clip-and-cap %s cut',
    (section) => {
      const cut = { ...preparedCut, section };
      expect(preparedCutErrors(cut)).toEqual([]);
      for (const invalid of [
        { group: MechPartGroup.Lower },
        { mode: SectionCutMode.REMOVE_SHELLS },
        { bounds: undefined },
      ])
        expect(preparedCutErrors({ ...cut, ...invalid })).toEqual(NO_CAP);
      for (const clipBounds of ['yes', null])
        expect(preparedCutErrors({ ...cut, clipBounds })).toEqual([
          'SectionCut[0]: clipBounds must be a boolean',
        ]);
    },
  );

  it.each([SectionId.HEAD, SectionId.LEFT_TORSO, SectionId.RIGHT_TORSO])(
    'refuses a procedural table that caps its %s cut',
    (section) => {
      const table = proceduralHardpointTable('procedural-test');
      const errors = (cut: Record<string, unknown>) =>
        hardpointTableErrors({ ...table, sectionCuts: [cut] });
      const cut = { ...preparedCut, section };
      expect(errors({ ...cut, clipBounds: false })).toEqual([]);
      expect(errors(cut)).toEqual([
        'SectionCut[0]: clipBounds requires a bounded gallery clip-and-cap cut',
      ]);
    },
  );

  it.each([
    SectionId.CENTER_TORSO,
    SectionId.LEFT_UPPER_ARM,
    SectionId.RIGHT_UPPER_ARM,
    SectionId.LEFT_THIGH,
    SectionId.RIGHT_THIGH,
  ])('refuses a prepared table that caps its %s cut', (section) => {
    const cut = { ...preparedCut, section };
    expect(preparedCutErrors(cut)).toEqual(NO_CAP);
    expect(preparedCutErrors({ ...cut, clipBounds: false })).toEqual([]);
  });

  it('only allows rigid gallery candidates to attach all weapons to Lower', () => {
    const base = validPreparedTable();
    const lower = base.hardpoints.map((h) => ({
      ...h,
      group: MechPartGroup.Lower,
    }));
    const rigid = {
      ...base,
      source: ChassisSource.GALLERY_CANDIDATE,
      rigid: true,
      hardpoints: lower,
    };
    expect(hardpointTableErrors(rigid)).toEqual([]);
    expect(
      isChassisHardpointTable({ ...rigid, hardpoints: base.hardpoints }),
    ).toBe(false);
    expect(isChassisHardpointTable({ ...rigid, rigid: 'true' })).toBe(false);
    expect(
      isChassisHardpointTable({
        ...rigid,
        source: ChassisSource.PREPARED_BODY,
      }),
    ).toBe(false);
  });

  it('binds an articulated gallery cockpit to its measured group and rejects contradictory evidence', () => {
    const base = validPreparedTable();
    const head = {
      ...base.hardpoints[0],
      location: MechLocation.HEAD,
      section: SectionId.HEAD,
      group: MechPartGroup.Lower,
    };
    const cut = {
      section: SectionId.HEAD,
      group: MechPartGroup.Lower,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [0, 0, 0], normal: [0, 0, 1] },
    };
    const gallery = {
      ...base,
      source: ChassisSource.GALLERY_CANDIDATE,
      hardpoints: [head],
      sectionCuts: [cut],
    };
    expect(hardpointTableErrors(gallery)).toEqual([]);
    for (const change of [
      { sectionCuts: [] },
      { sectionCuts: [{ ...cut, group: MechPartGroup.Upper }] },
      { sectionCuts: [cut, { ...cut, group: MechPartGroup.Upper }] },
      { hardpoints: [{ ...head, group: MechPartGroup.Upper }] },
      { source: ChassisSource.PREPARED_BODY },
      { rigid: true, sectionCuts: [{ ...cut, group: MechPartGroup.Upper }] },
    ])
      expect(isChassisHardpointTable({ ...gallery, ...change })).toBe(false);
    expect(() =>
      hardpointTableErrors({ ...gallery, sectionCuts: [null] }),
    ).not.toThrow();
  });

  it('does not admit special leg sections in legacy biped tables', () => {
    const base = validPreparedTable();
    expect(
      isChassisHardpointTable({
        ...base,
        sections: [...base.sections, SectionId.CENTER_SHIN],
      }),
    ).toBe(false);
    expect(
      isChassisHardpointTable({
        ...base,
        hardpoints: [{ ...base.hardpoints[0], section: SectionId.CENTER_SHIN }],
      }),
    ).toBe(false);
  });

  it('rejects non-finite mounting depths', () => {
    const table = validPreparedTable();
    const hardpoints = [{ ...table.hardpoints[0], collarFront: Infinity }];
    expect(hardpointTableErrors({ ...table, hardpoints }).join(' ')).toMatch(
      /right-elbow.*collarFront/,
    );
  });

  it('rejects malformed saddle dimensions', () => {
    const table = validPreparedTable();
    for (const saddle of [
      { center: [0, 1, 0], size: [1, 1, 1] },
      { center: [1, 2, 3], size: [1, 0, 1] },
      { center: [1, 0, 0], size: [1, 1, 1], rake: [NaN, 0] },
      { center: [1, 0, 0], size: [1, 1, 1], rake: [0] },
      { center: [1, 0, 0], size: [1, 1, 1], rake: [1, 1] },
      // A side support extends back to the bore at x = 0.
      { center: [2, 0, 0], size: [1, 1, 1], rake: [-0.6, 0] },
      { center: [0, Infinity, 0], size: [1, 1, 1] },
      { center: [0, 0, 0], size: [1, 1] },
    ]) {
      const hardpoints = [{ ...table.hardpoints[0], saddle }];
      expect(hardpointTableErrors({ ...table, hardpoints }).join(' ')).toMatch(
        /right-elbow.*saddle/,
      );
    }
  });

  it.each([
    null,
    { width: 0, height: 2, front: 0 },
    { width: 3, height: -1, front: 0 },
    { width: 3, height: 2, front: NaN },
    { width: Infinity, height: 2, front: 0 },
  ])('rejects an invalid pod face %p at the registry boundary', (podFace) => {
    const table = validPreparedTable();
    const hardpoints = [{ ...table.hardpoints[0], podFace }];
    expect(hardpointTableErrors({ ...table, hardpoints }).join(' ')).toMatch(
      /right-elbow.*podFace/,
    );
  });

  it('requires a backing plate deep enough to reach behind the pod face', () => {
    const table = validPreparedTable();
    const seat = {
      ...table.hardpoints[0],
      podFace: { width: 2, height: 2, front: 0.4 },
    };
    for (const emptyCover of [undefined, { width: 2, height: 2, depth: 0.1 }]) {
      const hardpoints = [{ ...seat, emptyCover }];
      expect(hardpointTableErrors({ ...table, hardpoints }).join(' ')).toMatch(
        /right-elbow.*backing/,
      );
    }
  });

  // The CLNT-6S has no centre-torso weapon: a fitted barrel seat keeps its
  // envelope for an occupant and closes its trimmed housing when empty.
  describe('fitted barrel seats with a plain empty cover', () => {
    const table = {
      ...validPreparedTable(),
      source: ChassisSource.GALLERY_CANDIDATE,
    };
    const fit = { width: 1.77, height: 1.77, front: 1.61, estimated: true };
    const cover = {
      width: 1.89,
      height: 1.89,
      depth: 0.45,
      material: MechPartMaterial.Armor,
    };
    const seat = {
      id: 'ct-front',
      section: SectionId.CENTER_TORSO,
      location: MechLocation.CENTER_TORSO,
      facing: HardpointFacing.FRONT,
      group: MechPartGroup.Upper,
      role: SeatRole.PRIMARY,
      customOnly: true,
      collarFront: 1,
      anchor: {
        kind: HardpointAnchorKind.SEAT,
        seatId: 'ct-front',
        rest: { ...IDENTITY_FRAME, scale: 1.0368 },
      },
      barrelFit: fit,
    };
    const errors = (hp: object, source = ChassisSource.GALLERY_CANDIDATE) =>
      hardpointTableErrors({ ...table, source, hardpoints: [hp] });
    const dedicated = expect.arrayContaining([
      expect.stringMatching(/ct-front: barrelFit .*dedicated seat/),
    ]);

    it('backs a measured bore on both sides without accepting an offset carrier or an estimated bore', () => {
      const bore = { ...seat, barrelFit: { width: 2, height: 2, front: 3 } };
      const saddle = { center: [0, -0.2, 0], size: [3, 0.8, 2.5] };
      expect(errors({ ...bore, saddle })).toEqual([]);
      expect(errors({ ...seat, saddle })).toEqual(dedicated);
      for (const center of [
        [1, -0.2, 0],
        [0, -1, 0],
        [0, 0, 2],
      ]) {
        expect(errors({ ...bore, saddle: { ...saddle, center } })).toEqual(
          dedicated,
        );
      }
    });

    it('frames one large launcher in a collar round a forearm bay', () => {
      const { barrelFit: _, ...plain } = seat;
      const rack = {
        slots: [
          {
            style: 'missile.srm.s1.r6',
            frame: IDENTITY_FRAME,
            plate: { width: 2.3, height: 2.7, front: 1, columns: 2 },
          },
        ],
        support: {
          center: [0, -0.5, 0],
          size: [2.6, 1.8, 3.7],
          material: MechPartMaterial.Armor,
          edge: 0.06,
          round: 0.12,
        },
      };
      const bay = {
        ...plain,
        id: 'ra-front',
        section: SectionId.RIGHT_FOREARM,
        location: MechLocation.RIGHT_ARM,
        anchor: { ...seat.anchor, seatId: 'ra-front' },
        podFace: { width: 2.3, height: 2.7, front: 0.9 },
        emptyCover: { width: 2.3, height: 2.7, depth: 1.2 },
        saddle: { center: [0, -0.3, 0], size: [2.5, 0.8, 2.7] },
        weaponLayouts: [rack],
      };
      const [slot] = rack.slots;
      const refused = expect.arrayContaining([
        expect.stringMatching(/ra-front: weaponLayouts require/),
      ]);
      expect(errors(bay)).toEqual([]);
      for (const change of [
        { saddle: undefined },
        { section: SectionId.RIGHT_UPPER_ARM },
        { weaponLayouts: [{ ...rack, support: undefined }] },
        { weaponLayouts: [{ ...rack, slots: [slot, slot] }] },
        {
          weaponLayouts: [{ ...rack, slots: [{ ...slot, plate: undefined }] }],
        },
        {
          weaponLayouts: [
            {
              ...rack,
              slots: [{ ...slot, style: 'laser.s2', plate: undefined }],
            },
          ],
        },
      ])
        expect(errors({ ...bay, ...change })).toEqual(refused);
    });

    it('accepts barrelFit with a plain emptyCover', () => {
      expect(errors(seat)).toEqual([]);
      expect(errors({ ...seat, emptyCover: cover })).toEqual([]);
      const unpainted = { width: 1.89, height: 1.89, depth: 0.45 };
      expect(errors({ ...seat, emptyCover: unpainted })).toEqual([]);
    });

    it('names each seat with a covered length once', () => {
      const named = (coveredLengths: unknown) =>
        errors({ ...seat, coveredLengths });
      expect(named(['ct-front', 'la-front'])).toEqual([]);
      for (const bad of [[], [''], [3], ['a', 'a'], 'ct-front'])
        expect(named(bad)).toEqual([
          'Hardpoint ct-front: coveredLengths must name seats, each once',
        ]);
    });

    it('names the weapons which suit a lens, each once', () => {
      const named = (lensLengths: unknown) => errors({ ...seat, lensLengths });
      expect(named({ 'la-front': ['laser.s2', 'pulse.s2'] })).toEqual([]);
      const lists = [[], [''], [3], ['a', 'a'], 'laser.s2'];
      for (const bad of [
        {},
        ['laser.s2'],
        'la-front',
        { '': ['laser.s2'] },
        ...lists.map((styles) => ({ 'la-front': styles })),
      ])
        expect(named(bad)).toEqual([
          'Hardpoint ct-front: lensLengths must name weapon styles per lens seat',
        ]);
    });

    it.each([
      ['podFace', { podFace: { width: 1.89, height: 1.89, front: 0.3 } }],
      [
        'saddle',
        { saddle: { center: [0.5, 0, 0] as const, size: [1, 1, 1] as const } },
      ],
      ['retainDoor', { emptyCover: { ...cover, retainDoor: true as const } }],
      // A cover takes a measured bore out of the ranking by bore size.
      ['a measured fit', { barrelFit: { ...fit, estimated: undefined } }],
    ])('still rejects barrelFit with an emptyCover and %s', (_name, change) => {
      expect(errors({ ...seat, emptyCover: cover, ...change })).toEqual(
        dedicated,
      );
    });

    it.each([
      { width: 0 },
      { height: NaN },
      { front: -1 },
      { width: 1e39 },
      { estimated: false },
      { sleeveWells: 2 },
    ])(
      'keeps rejecting an invalid barrelFit %p with or without a cover',
      (change) => {
        const bad = { ...seat, barrelFit: { ...fit, ...change } };
        expect(errors(bad)).toEqual(dedicated);
        expect(errors({ ...bad, emptyCover: cover })).toEqual(dedicated);
      },
    );

    it('accepts a round socket only as the circle around its square bore', () => {
      const round = {
        width: 1.4,
        height: 1.4,
        front: 0.96,
        socketRadius: 1.4 * Math.SQRT1_2,
      };
      expect(errors({ ...seat, barrelFit: round })).toEqual([]);
      for (const change of [
        { socketRadius: 0 },
        { socketRadius: NaN },
        { socketRadius: 1.3 },
        { height: 1.5 },
        { estimated: true },
        { sleeveWells: 3 },
      ])
        expect(errors({ ...seat, barrelFit: { ...round, ...change } })).toEqual(
          dedicated,
        );
    });

    it('keeps rejecting invalid covers and non-candidate barrel seats', () => {
      for (const emptyCover of [
        { ...cover, width: 0 },
        { ...cover, depth: -1 },
        { ...cover, material: 'paint' },
        'cover',
      ])
        expect(errors({ ...seat, emptyCover })).toEqual(
          expect.arrayContaining([
            expect.stringMatching(/ct-front: (invalid )?emptyCover/),
          ]),
        );
      for (const hp of [seat, { ...seat, emptyCover: cover }])
        expect(errors(hp, ChassisSource.PREPARED_BODY)).toEqual(
          expect.arrayContaining([
            expect.stringMatching(/barrelFit requires a gallery candidate/),
          ]),
        );
    });
  });

  describe('measured launcher profiles', () => {
    const table = validPreparedTable();
    function candidate(x = 0, z = 0, width = 8, height = 4) {
      const outline = [
        [x - width / 2, z - height / 2],
        [x + width / 2, z - height / 2],
        [x + width / 2, z + height / 2],
        [x - width / 2, z + height / 2],
      ] as const;
      return {
        ...table.hardpoints[0],
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: 'right-elbow',
          rest: IDENTITY_FRAME,
        },
        podFace: { width, height, front: 1.5, profile: { outline } },
        emptyCover: { width, height, depth: 1.9 },
      };
    }
    const errors = (seat: unknown, source = ChassisSource.GALLERY_CANDIDATE) =>
      hardpointTableErrors({ ...table, source, hardpoints: [seat] });

    it('allows an offset rim outside the seat origin at a rotated, scaled anchor', () => {
      const seat = candidate(9, -3);
      expect(
        errors({
          ...seat,
          anchor: {
            ...seat.anchor,
            rest: {
              origin: [4, 9, 3],
              forward: [1, 0, 0],
              up: [0, 0, 1],
              scale: 0.25,
            },
          },
        }),
      ).toEqual([]);
    });

    it.each([ChassisSource.PREPARED_BODY, ChassisSource.PROCEDURAL_RECIPE])(
      'does not admit measured profiles on %s tables',
      (source) => {
        expect(errors(candidate(), source)).toEqual([
          expect.stringMatching(/profile.*candidate/i),
        ]);
      },
    );

    it.each([{ width: 7.99 }, { height: 4.01 }])(
      'rejects face dimensions inconsistent with the measured perimeter %p',
      (dimensions) => {
        const seat = candidate();
        expect(
          errors({ ...seat, podFace: { ...seat.podFace, ...dimensions } }),
        ).toEqual([expect.stringMatching(/profile/i)]);
      },
    );

    it.each([
      [16.01, 0],
      [0, -8.01],
    ])(
      'rejects an unrelated perimeter more than two spans away at (%s, %s)',
      (x, z) => {
        expect(errors(candidate(x, z))).toEqual([
          expect.stringMatching(/profile/i),
        ]);
      },
    );

    it('rejects unrepresentable local vertices even with a compensating seat scale', () => {
      const seat = candidate(0, 0, 2e40, 2e40);
      const rest = { ...IDENTITY_FRAME, scale: 1e-40 };
      expect(errors({ ...seat, anchor: { ...seat.anchor, rest } })).toEqual([
        expect.stringMatching(/profile/i),
      ]);
    });

    it.each([{ scale: 1e38 }, { origin: [0, 0, -1e40] }])(
      'rejects a profile that overflows after placement %p',
      (placement) => {
        const seat = candidate();
        const rest = { ...IDENTITY_FRAME, ...placement };
        expect(errors({ ...seat, anchor: { ...seat.anchor, rest } })).toEqual([
          expect.stringMatching(/profile/i),
        ]);
      },
    );

    it('checks the back of the insert as well as the face', () => {
      const seat = candidate();
      const rest = { ...IDENTITY_FRAME, scale: 2 };
      expect(
        errors({
          ...seat,
          anchor: { ...seat.anchor, rest },
          emptyCover: { ...seat.emptyCover, depth: 2e38 },
        }),
      ).toEqual([expect.stringMatching(/profile/i)]);
    });
  });

  it('accepts a valid prepared-body hardpoint table', () => {
    const table = validPreparedTable();
    expect(hardpointTableErrors(table)).toEqual([]);
    expect(isChassisHardpointTable(table)).toBe(true);
  });

  it('rejects non-objects, wrong version, and non-biped configuration', () => {
    expect(hardpointTableErrors(null).length).toBeGreaterThan(0);
    expect(hardpointTableErrors([]).length).toBeGreaterThan(0);

    const badVersion = { ...validPreparedTable(), version: 2 };
    expect(hardpointTableErrors(badVersion).length).toBeGreaterThan(0);
    expect(isChassisHardpointTable(badVersion)).toBe(false);

    const quad = {
      ...validPreparedTable(),
      configuration: MechConfiguration.QUAD,
    };
    expect(hardpointTableErrors(quad).length).toBeGreaterThan(0);
  });

  it('rejects duplicate hardpoint IDs, invalid sections, and non-biped locations', () => {
    const base = validPreparedTable();
    const dupId = {
      ...base,
      hardpoints: [base.hardpoints[0], base.hardpoints[0]],
    };
    expect(hardpointTableErrors(dupId).join('\n')).toMatch(/duplicate/i);

    const badSection = {
      ...base,
      sections: [SectionId.PELVIS, 'not-a-section'],
    };
    expect(hardpointTableErrors(badSection).length).toBeGreaterThan(0);

    const badHpSection = {
      ...base,
      hardpoints: [{ ...base.hardpoints[0], section: 'bogus-section' }],
    };
    expect(hardpointTableErrors(badHpSection).length).toBeGreaterThan(0);

    const nonBipedLoc = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[1],
          location: MechLocation.FRONT_LEFT_LEG,
        },
      ],
    };
    expect(hardpointTableErrors(nonBipedLoc).length).toBeGreaterThan(0);
  });

  it('rejects hardpoint group mismatches against isUntwistedLegWeaponLocation', () => {
    const base = validPreparedTable();
    const legUpper = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[1],
          location: MechLocation.LEFT_LEG,
          group: MechPartGroup.Upper,
        },
      ],
    };
    expect(hardpointTableErrors(legUpper).length).toBeGreaterThan(0);

    const armLower = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[0],
          location: MechLocation.RIGHT_ARM,
          group: MechPartGroup.Lower,
        },
      ],
    };
    expect(hardpointTableErrors(armLower).length).toBeGreaterThan(0);
  });

  it('rejects joints whose parent disagrees with SECTION_TREE or whose frame is invalid', () => {
    const base = validPreparedTable();
    const wrongParent = {
      ...base,
      joints: [
        {
          section: SectionId.LEFT_UPPER_ARM,
          parent: SectionId.LEFT_TORSO,
          rest: IDENTITY_FRAME,
        },
      ],
    };
    expect(hardpointTableErrors(wrongParent).length).toBeGreaterThan(0);

    const pelvisJoint = {
      ...base,
      joints: [
        {
          section: SectionId.PELVIS,
          parent: SectionId.CENTER_TORSO,
          rest: IDENTITY_FRAME,
        },
      ],
    };
    expect(hardpointTableErrors(pelvisJoint).length).toBeGreaterThan(0);

    const badJointFrame = {
      ...base,
      joints: [
        {
          section: SectionId.LEFT_SHOULDER,
          parent: SectionId.LEFT_TORSO,
          rest: {
            origin: [0, 0, 0],
            forward: [0, 2, 0],
            up: [0, 0, 1],
            scale: 1,
          },
        },
      ],
    };
    expect(hardpointTableErrors(badJointFrame).length).toBeGreaterThan(0);
  });

  it('rejects seat anchors with invalid or malformed frames without throwing', () => {
    const base = validPreparedTable();
    const badSeatFrame = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[0],
          anchor: {
            kind: HardpointAnchorKind.SEAT,
            seatId: 'right-elbow',
            rest: {
              origin: [0, 0, 0],
              forward: [0, 1, 0],
              up: [0, 0, 1],
              scale: 0,
            },
          },
        },
      ],
    };
    expect(hardpointTableErrors(badSeatFrame).length).toBeGreaterThan(0);

    const malformedSeatFrame = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[0],
          anchor: {
            kind: HardpointAnchorKind.SEAT,
            seatId: 'right-elbow',
            rest: null,
          },
        },
      ],
    };
    expect(() => hardpointTableErrors(malformedSeatFrame)).not.toThrow();
    expect(hardpointTableErrors(malformedSeatFrame).length).toBeGreaterThan(0);
  });

  it('evaluates hardpointOmitted through effectiveSection (including torso-hosted arm pods)', () => {
    const forearmHp: IHardpoint = {
      id: 'left-forearm',
      section: SectionId.LEFT_FOREARM,
      location: MechLocation.LEFT_ARM,
      facing: HardpointFacing.FRONT,
      group: MechPartGroup.Upper,
      anchor: { kind: HardpointAnchorKind.PROCEDURAL },
    };
    const torsoHostedArmPod: IHardpoint = {
      id: 'left-pod',
      section: SectionId.LEFT_TORSO,
      location: MechLocation.LEFT_ARM,
      facing: HardpointFacing.FRONT,
      group: MechPartGroup.Upper,
      anchor: { kind: HardpointAnchorKind.PROCEDURAL },
    };
    const shoulderHp: IHardpoint = {
      id: 'left-shoulder-lrm',
      section: SectionId.LEFT_SHOULDER,
      location: MechLocation.LEFT_TORSO,
      facing: HardpointFacing.FRONT,
      group: MechPartGroup.Upper,
      anchor: { kind: HardpointAnchorKind.PROCEDURAL },
    };

    const armLost = omittedSectionsForLocations(['left_arm']);
    const torsoLost = omittedSectionsForLocations(['left_torso']);

    expect(hardpointOmitted(forearmHp, [])).toBe(false);
    expect(hardpointOmitted(forearmHp, [SectionId.LEFT_HAND])).toBe(false);
    expect(hardpointOmitted(forearmHp, [SectionId.LEFT_FOREARM])).toBe(true);
    expect(hardpointOmitted(forearmHp, armLost)).toBe(true);
    expect(hardpointOmitted(forearmHp, torsoLost)).toBe(true);

    // Torso-hosted arm pod still drops when LEFT_ARM is lost.
    expect(hardpointOmitted(torsoHostedArmPod, armLost)).toBe(true);
    expect(hardpointOmitted(torsoHostedArmPod, torsoLost)).toBe(true);
    // Shoulder-hosted LT weapon survives arm loss and drops with LT loss.
    expect(hardpointOmitted(shoulderHp, armLost)).toBe(false);
    expect(hardpointOmitted(shoulderHp, torsoLost)).toBe(true);
  });

  it('validates optional role, customOnly, emptyCover, and sectionCuts fields', () => {
    const base = validPreparedTable();
    const extended: IChassisHardpointTable = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[0],
          role: SeatRole.ALTERNATE,
          customOnly: false,
          emptyCover: {
            width: 2.0,
            height: 1.5,
            depth: 0.4,
            material: MechPartMaterial.Armor,
          },
        },
        base.hardpoints[1],
      ],
      sectionCuts: [
        {
          section: SectionId.LEFT_UPPER_ARM,
          group: MechPartGroup.Upper,
          mode: SectionCutMode.REMOVE_SHELLS,
          plane: { point: [-6.5, 0, 0], normal: [-1, 0, 0] },
        },
        {
          section: SectionId.LEFT_TORSO,
          group: MechPartGroup.Upper,
          mode: SectionCutMode.CLIP_AND_CAP,
          plane: { point: [-3.5, 0, 0], normal: [-1, 0, 0] },
          bounds: { lo: [-10, -8, 28], hi: [0, 8, 46] },
        },
      ],
    };
    expect(hardpointTableErrors(extended)).toEqual([]);
    expect(isChassisHardpointTable(extended)).toBe(true);

    expect(
      hardpointTableErrors({
        ...base,
        hardpoints: [{ ...base.hardpoints[0], role: 'bad-role' }],
      }).length,
    ).toBeGreaterThan(0);

    expect(
      hardpointTableErrors({
        ...base,
        hardpoints: [
          {
            ...base.hardpoints[0],
            emptyCover: { width: -1, height: 1, depth: 0.5 },
          },
        ],
      }).length,
    ).toBeGreaterThan(0);

    expect(
      hardpointTableErrors({
        ...base,
        sectionCuts: [
          {
            section: SectionId.LEFT_TORSO,
            group: MechPartGroup.Upper,
            mode: SectionCutMode.CLIP_AND_CAP,
            plane: { point: [-3.5, 0, 0], normal: [0, 0, 0] },
          },
        ],
      }).length,
    ).toBeGreaterThan(0);

    expect(
      hardpointTableErrors({
        ...base,
        sectionCuts: [
          {
            section: SectionId.LEFT_TORSO,
            group: MechPartGroup.Upper,
            mode: SectionCutMode.CLIP_AND_CAP,
            plane: { point: [-3.5, 0, 0], normal: [-1, 0, 0] },
            bounds: { lo: [5, 0, 0], hi: [2, 10, 10] },
          },
        ],
      }).length,
    ).toBeGreaterThan(0);
  });
});
