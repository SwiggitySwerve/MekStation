/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  SectionCutMode,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { refineSeats, type GalleryTable } from '../gallery/refine';
import { refineSupport } from '../gallery/refineSupport';
import { HEEL_INSET } from '../gallery/seats';

function seat(x: number, id = 'rt-front'): ISeatHardpoint {
  return {
    id,
    group: G.Upper,
    location: L.RIGHT_TORSO,
    section: S.RIGHT_TORSO,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { ...IDENTITY_FRAME, origin: [x, 0, 0] },
    },
  };
}

const fixture: GalleryTable = {
  version: 1,
  chassisId: 'artist',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  sections: [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, S.RIGHT_HAND],
  hardpoints: [seat(0), seat(5, 'rt-front-2')],
  joints: [],
  sectionCuts: [
    {
      section: S.RIGHT_UPPER_ARM,
      group: G.Upper,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: { point: [3, 0, 0], normal: [1, 0, 0] },
    },
  ],
};
const rows: IMiniatureMount[][] = [
  'probe',
  'custom',
  'stock',
  'unaffected',
].map((instanceId) => [
  {
    instanceId,
    location: instanceId === 'unaffected' ? L.HEAD : L.RIGHT_TORSO,
    name: 'PPC',
    equipmentId: 'PPC',
  },
]);
const support = 'cut-support:right-upper-arm@rt-front-2';
const seam = 'cut-open:head@11';
const baseline = {
  table: fixture,
  moved: ['rt-front'],
  issues: [[], [], ['blocked:other[0]'], []],
};
const xOf = (t: GalleryTable) => t.hardpoints[1].anchor.rest.origin[0];
const alt = (x: number) => seat(x, 'rt-front-2');

describe('armored contacts for adjacent barrel envelopes', () => {
  const barrel = { width: 2, height: 2, front: 4, estimated: true as const };
  const estimated = (x: number) => ({ ...alt(x), barrelFit: barrel });
  const fixed = { ...seat(3.4), barrelFit: { width: 2, height: 2, front: 4 } };
  const collision = 'collision:rt-front[0]/rt-front-2[0]';
  const fit = {
    table: { ...fixture, hardpoints: [fixed, estimated(5)] },
    moved: [],
    issues: [[], [], [collision], []],
  };
  const sample = (x: number) => ({
    at: [x, HEEL_INSET, 0] as const,
    group: G.Upper,
    section: S.RIGHT_TORSO,
  });
  const collar = {
    location: L.RIGHT_TORSO,
    rear: false,
    kind: 'trim' as const,
    center: sample(5).at,
    width: 2,
    height: 2,
    removedTriangles: 12,
    capTriangles: 2,
    envelope: { width: 2, height: 2, reach: 4 - HEEL_INSET },
  };
  const contacts = {
    paired: [collar],
    placements: () => [
      {
        hardpointId: 'rt-front-2',
        instanceId: 'stock',
        style: 'ppc.s2' as const,
        section: S.RIGHT_TORSO,
      },
    ],
    samples: () => [
      { ...sample(5.41), group: G.Lower },
      { ...sample(5.42), section: S.RIGHT_UPPER_ARM },
      sample(5.5),
      sample(5.6),
      sample(5.7),
      sample(5.8),
      sample(6.2),
    ],
  };
  const verify = {
    checkLoadout: (loadout: readonly IMiniatureMount[], t: GalleryTable) =>
      xOf(t) === 5.5 && loadout[0].instanceId === 'custom'
        ? ['blocked:rt-front[0]']
        : [],
    checkSections: (t: GalleryTable) => (xOf(t) === 5.6 ? [support] : []),
  };
  it('preserves the fitted size, section, all other guns and damage contacts on the first clear patch', () => {
    const result = refineSupport(fit, rows, verify, () => [], contacts);
    expect(xOf(result.table)).toBe(5.7);
    expect(result.table.hardpoints[0]).toBe(fixed);
    expect(result.table.hardpoints[1]).toEqual(estimated(5.7));
    expect(result.moved).toEqual(['rt-front-2']);
    expect(result.issues).toEqual([[], [], [], []]);
    expect(result.sectionIssues).toEqual([]);
    expect(xOf(fit.table)).toBe(5);
    expect(fit.issues[2]).toEqual([collision]);
  });
  it('prefers a verified studio contact on the second mesh and rejects a mismatched detail', () => {
    const run = (x: number) =>
      refineSupport(fit, rows, verify, () => [], {
        ...contacts,
        reference: [estimated(x)],
      });
    expect(xOf(run(5.8).table)).toBe(5.8);
    expect(run(9).table).toBe(fit.table);
  });
  it.each(['blocked:rt-front-2[0]', 'cross-group:rt-front-2'])(
    'resolves %s only when the original collar assignment survives',
    (problem) => {
      const failed = { ...fit, issues: [[], [], [problem], []] };
      const search = {
        ...contacts,
        samples: () => [sample(4.2)],
        placements: () => [
          ...contacts.placements(),
          {
            ...contacts.placements()[0],
            hardpointId: 'rt-front',
            instanceId: 'other',
          },
        ],
      };
      const root = {
        ...collar,
        center: sample(4.5).at,
        width: 2.4,
        height: 2.4,
      };
      const run = (x: number) =>
        refineSupport(failed, rows, verify, () => [], {
          ...search,
          paired: [{ ...collar, center: sample(x).at }, root],
        });
      // The proposed patch also fits the first collar at x=3.7.
      // Re-registering it there would silently exchange the two guns.
      expect(run(3.7).table).toBe(fit.table);
      expect(xOf(run(3).table)).toBe(4.2);
    },
  );
  it('never moves a measured bore or leaves the verified collar to solve a collision', () => {
    const anchorOnly = {
      ...fit,
      table: {
        ...fit.table,
        hardpoints: [fixed, { ...alt(5), barrelFit: fixed.barrelFit }],
      },
    };
    expect(
      refineSupport(anchorOnly, rows, verify, () => [], contacts).table,
    ).toBe(anchorOnly.table);
    for (const change of [
      { samples: () => [sample(6.2)] },
      { placements: () => [] },
      { paired: [] },
    ])
      expect(
        refineSupport(fit, rows, verify, () => [], { ...contacts, ...change })
          .table,
      ).toBe(fit.table);
  });
});

describe('fitting seats on armor that survives damage', () => {
  it('checks a healthy table once and skips unrelated error codes and unknown seats', () => {
    const checkSections = jest.fn(() => [
      seam,
      'cut-support:right-upper-arm@rt-front-20',
      'cut-hardware:right-upper-arm',
    ]);
    const checkLoadout = jest.fn(() => []);
    const alternatives = jest.fn(() => [alt(3)]);
    const result = refineSupport(
      baseline,
      rows,
      { checkSections, checkLoadout },
      alternatives,
    );
    expect(result.table).toBe(fixture);
    expect(result.issues).toBe(baseline.issues);
    expect(checkSections).toHaveBeenCalledTimes(1);
    expect(checkLoadout).not.toHaveBeenCalled();
    expect(alternatives).not.toHaveBeenCalled();
  });

  it('rechecks every affected design and the whole cascade before moving only the named seat', () => {
    const checkSections = jest.fn((t: GalleryTable) => {
      switch (xOf(t)) {
        case 5:
          return [seam, support];
        case 3:
          return [seam, 'cut-support:left-thigh@ll-front'];
        case 2:
          return [support];
        default:
          return [seam];
      }
    });
    const checkLoadout = jest.fn(
      (mounts: readonly IMiniatureMount[], t: GalleryTable) => {
        if (mounts[0].instanceId === 'stock' && xOf(t) === 4)
          return ['blocked:replacement[0]'];
        return [];
      },
    );
    const alternatives = jest.fn(() => [alt(4), alt(3), alt(2), alt(1)]);
    const result = refineSupport(
      baseline,
      rows,
      { checkSections, checkLoadout },
      alternatives,
    );
    expect(alternatives).toHaveBeenCalledTimes(1);
    expect(alternatives).toHaveBeenCalledWith(
      fixture.hardpoints,
      'rt-front-2',
      [S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, S.RIGHT_HAND],
    );
    expect(xOf(result.table)).toBe(1);
    expect(result.moved).toEqual(['rt-front', 'rt-front-2']);
    expect(result.table.hardpoints[0]).toBe(fixture.hardpoints[0]);
    expect(result.issues).toEqual([[], [], [], []]);
    expect(result.sectionIssues).toEqual([seam]);
    expect(xOf(fixture)).toBe(5);
    expect(baseline.issues[2]).toEqual(['blocked:other[0]']);
    expect(
      checkLoadout.mock.calls
        .filter(([, t]) => xOf(t) === 1)
        .map(([r]) => r[0].instanceId),
    ).toEqual(['probe', 'custom', 'stock']);
    expect(
      checkLoadout.mock.calls.some(([r]) => r[0].instanceId === 'unaffected'),
    ).toBe(false);
  });

  it('never trades a location or physical section for a pass and bounds failed retries', () => {
    const checkSections = jest.fn((t: GalleryTable) =>
      t.hardpoints[1].section !== S.RIGHT_TORSO ? [] : [support],
    );
    const checkLoadout = jest.fn(() => []);
    const candidates = [
      { ...alt(1), section: S.RIGHT_UPPER_ARM, location: L.RIGHT_ARM },
      { ...alt(2), section: S.RIGHT_SHOULDER },
      ...Array.from({ length: 20 }, (_, i) => alt(i + 10)),
    ];
    const result = refineSupport(
      baseline,
      rows,
      { checkSections, checkLoadout },
      () => candidates,
    );
    expect(result.table).toBe(fixture);
    expect(result.sectionIssues).toEqual([support]);
    expect(checkSections.mock.calls.length).toBeGreaterThan(1);
    expect(checkSections.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it('never moves or removes a measured opening, cover, or saddle to clear a test', () => {
    const podFace = { width: 2, height: 1, front: 0.75 };
    const emptyCover = { width: 2, height: 1, depth: 1 };
    const saddle = { center: [1, 0, 0] as const, size: [2, 1, 1] as const };
    for (const fixed of [{ podFace, emptyCover }, { emptyCover }, { saddle }]) {
      const fitted = {
        ...fixture,
        hardpoints: [seat(0), { ...alt(5), ...fixed }],
      };
      const checkSections = (t: GalleryTable) =>
        xOf(t) === 5 ? [support] : [];
      const checkLoadout = (
        _rows: readonly IMiniatureMount[],
        t: GalleryTable,
      ) => (xOf(t) === 5 ? ['blocked:rt-front-2[0]'] : []);
      const alternatives = () => [alt(3), { ...alt(2), ...fixed }];
      const fit = refineSeats(fitted, rows, checkLoadout, alternatives);
      expect(fit.table).toBe(fitted);
      const result = refineSupport(
        fit,
        rows,
        { checkLoadout, checkSections },
        alternatives,
      );
      expect(result.table).toBe(fitted);
      expect(result.sectionIssues).toEqual([support]);
    }
  });

  it('compares a second change against the latest accepted damage and loadout results', () => {
    const first = 'cut-support:right-upper-arm@rt-front';
    const checkSections = (t: GalleryTable) => [
      ...(t.hardpoints[0].anchor.rest.origin[0] === 0 ? [first] : []),
      ...(xOf(t) === 5 ? [support] : []),
    ];
    const checkLoadout = (
      mounts: readonly IMiniatureMount[],
      t: GalleryTable,
    ) =>
      mounts[0].instanceId === 'stock' && xOf(t) === 1
        ? ['blocked:other[0]']
        : [];
    const result = refineSupport(
      baseline,
      rows,
      { checkSections, checkLoadout },
      (placed, id) => {
        if (id === 'rt-front') return [seat(-1)];
        expect(placed[0].anchor.rest.origin[0]).toBe(-1);
        return [alt(1), alt(2)];
      },
    );
    expect(xOf(result.table)).toBe(2);
    expect(result.sectionIssues).toEqual([]);
    expect(result.moved).toEqual(['rt-front', 'rt-front-2']);
    expect(result.issues).toEqual([[], [], [], []]);
  });
});
