/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  applyFrame,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable, Loadout } from '../gallery/refine';
import type { IRemoval } from '../gallery/types';

import { fitBarrels } from '../gallery/barrels';
import { HEEL_INSET } from '../gallery/seats';
import { refineSocketContacts } from '../gallery/socketContacts';

function seat(head: boolean, z: number, scale = 1): ISeatHardpoint {
  const id = head ? 'hd-front' : 'ct-front';
  return {
    id,
    group: G.Upper,
    location: head ? L.HEAD : L.CENTER_TORSO,
    section: head ? S.HEAD : S.CENTER_TORSO,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { ...IDENTITY_FRAME, scale, origin: [0, -HEEL_INSET * scale, z] },
    },
  };
}

const head = seat(true, 12);
const chest = seat(false, 9);
const table: GalleryTable = {
  version: 1,
  chassisId: 'artist',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  sections: [S.HEAD, S.CENTER_TORSO],
  hardpoints: [head, chest],
  joints: [],
};
const collar: IRemoval = {
  kind: 'shell',
  location: L.HEAD,
  rear: false,
  center: [0, 0, 10],
  width: 3.5,
  height: 2,
  reach: 1.8,
  removedTriangles: 120,
  capTriangles: 0,
  envelope: { width: 3.5, height: 2, reach: 1.8 },
};
const rows = ['probe', 'custom', 'stock'].map((instanceId) => [
  { instanceId, location: L.HEAD, name: 'PPC', equipmentId: 'PPC' },
  {
    instanceId: instanceId + '-ct',
    location: L.CENTER_TORSO,
    name: 'PPC',
    equipmentId: 'PPC',
  },
]);
const state = { table, moved: [], issues: [[], [], []], sectionIssues: [] };
const sample = (z: number) => ({
  at: [0, 0, z] as const,
  group: G.Upper,
  section: S.HEAD,
});
const contacts = {
  paired: [collar],
  samples: () => [
    sample(11.2),
    { ...sample(10.1), group: G.Lower },
    { ...sample(10.2), section: S.CENTER_TORSO },
    sample(10.8),
    sample(10.7),
  ],
  placements: () => [
    {
      instanceId: 'stock',
      hardpointId: head.id,
      style: 'ppc.s2' as const,
      section: S.HEAD,
    },
  ],
  alternatives: () => [seat(false, 8), seat(false, 7), seat(false, 6)],
};
const z = (t: GalleryTable, i: number) => t.hardpoints[i].anchor.rest.origin[2];
const clash = 'collision:hd-front[0]/ct-front[0]';
const verifier = {
  checkLoadout: (row: Loadout, t: GalleryTable) => {
    if (z(t, 0) < 11 && z(t, 1) === 9) return [clash];
    if (z(t, 1) === 8 && row[0].instanceId === 'stock')
      return ['blocked:ct-front[0]'];
    return [];
  },
  checkSections: (t: GalleryTable) =>
    z(t, 1) === 7 ? ['cut-support:head@ct-front'] : [],
};

describe('overlapping socket and bare armor contacts', () => {
  it('seats the full envelope above the neck and moves only the interfering unmeasured plug', () => {
    const result = refineSocketContacts(state, rows, verifier, contacts);
    const [fitted] = result.table.hardpoints;
    expect(result.moved).toEqual([head.id, chest.id]);
    expect(z(result.table, 0)).toBe(10.7);
    expect(z(result.table, 1)).toBe(6);
    expect(fitted.barrelFit).toEqual({
      estimated: true,
      width: 3.5,
      height: 2,
      front: HEEL_INSET + 1.8,
    });
    expect(result.sectionIssues).toEqual([]);
    expect(result.issues).toEqual([[], [], []]);
    expect(table.hardpoints).toEqual([head, chest]);
  });
  it('preserves the verified studio contact and physical profile even when the coarse patch is smaller', () => {
    const prior = fitBarrels([collar], [seat(true, 10)])[0];
    const small = fitBarrels([collar], [seat(true, 10, 0.65)])[0];
    const initial = {
      ...state,
      table: { ...table, hardpoints: [small, seat(false, 6)] },
    };
    const result = refineSocketContacts(initial, rows, verifier, {
      ...contacts,
      reference: [prior, seat(false, 6)],
    });
    const [adjusted] = result.table.hardpoints;
    expect(result.moved).toEqual([head.id]);
    expect(adjusted).toEqual(prior);
    expect(
      applyFrame(adjusted.anchor.rest, [0, adjusted.barrelFit!.front, 0])[1],
    ).toBeCloseTo(1.8, 12);
  });
  it('does not turn a disputed bore, hidden patch, unmatched occupant or conflicting detail into a contact', () => {
    for (const change of [
      { paired: [] },
      { paired: [{ ...collar, envelope: undefined }] },
      {
        paired: [
          { ...collar, axis: { ...collar.envelope!, frame: IDENTITY_FRAME } },
        ],
      },
      { paired: [collar, { ...collar }] },
      { samples: () => [sample(11.2)] },
      { placements: () => [] },
      { reference: [head, chest] },
    ])
      expect(
        refineSocketContacts(state, rows, verifier, { ...contacts, ...change }),
      ).toBe(state);
  });
  it('leaves the neighboring plug fixed if already registered or on a different physical section', () => {
    const root = {
      ...collar,
      location: L.CENTER_TORSO,
      center: [0, 0, 9] as const,
    };
    const placements = () => [
      ...contacts.placements(),
      {
        instanceId: 'stock-ct',
        hardpointId: chest.id,
        style: 'ppc.s2' as const,
        section: S.CENTER_TORSO,
      },
    ];
    for (const change of [
      { paired: [collar, root], placements },
      { alternatives: () => [{ ...seat(false, 6), section: S.HEAD }] },
      { alternatives: () => [{ ...seat(false, 6), group: G.Lower }] },
      { alternatives: () => [{ ...seat(false, 6), location: L.HEAD }] },
      { alternatives: () => [seat(false, 7)] },
    ])
      expect(
        refineSocketContacts(state, rows, verifier, { ...contacts, ...change }),
      ).toBe(state);
  });
  it('rejects any trial that moves a failure from one loadout to another or breaks section support', () => {
    for (const change of [
      { checkSections: () => ['cut-support:head@ct-front'] },
      {
        checkLoadout: (row: Loadout) =>
          row[0].instanceId === 'custom' ? ['blocked:ct-front[0]'] : [],
      },
    ])
      expect(
        refineSocketContacts(state, rows, { ...verifier, ...change }, contacts),
      ).toBe(state);
  });
});
