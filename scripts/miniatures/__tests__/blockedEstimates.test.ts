/**
 * An estimated barrel which ends inside the body gives no length.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  IBarrelFit,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable, ISeatFit } from '../gallery/refine';

import { markBlockedEstimates } from '../gallery/blockedEstimates';

const gun = (instanceId: string): IMiniatureMount => ({
  instanceId,
  equipmentId: instanceId,
  name: instanceId,
  location: L.LEFT_ARM,
});
const rows = [[gun('laser')], [gun('ppc')]];
const estimate: IBarrelFit = { width: 2, height: 2, front: 3, estimated: true };

function table(barrelFit: IBarrelFit): GalleryTable {
  const seat: ISeatHardpoint = {
    id: 'la-front',
    section: S.LEFT_FOREARM,
    location: L.LEFT_ARM,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'la-front',
      rest: IDENTITY_FRAME,
    },
    barrelFit,
  };
  return {
    version: 1,
    chassisId: 'fixture',
    source: ChassisSource.GALLERY_CANDIDATE,
    configuration: MechConfiguration.BIPED,
    sections: [S.LEFT_FOREARM],
    joints: [],
    hardpoints: [seat],
  };
}

/** The issues of the two guns at the estimated and at the table's length. */
type Issues = readonly [readonly string[], readonly string[]];

function mark(
  fit: IBarrelFit,
  short: Issues,
  long: Issues,
  studio?: IBarrelFit,
) {
  const check = (row: readonly IMiniatureMount[], t: GalleryTable) => {
    const at = t.hardpoints[0].barrelFit!.blocked ? long : short;
    return [...at[rows.findIndex(([m]) => m === row[0])]];
  };
  const start = table(fit);
  const initial: ISeatFit = {
    table: start,
    issues: rows.map((row) => check(row, start)),
    moved: [],
  };
  return markBlockedEstimates(
    initial,
    rows,
    check,
    studio && table(studio).hardpoints,
  );
}
const flagOf = (fit: ISeatFit) => fit.table.hardpoints[0].barrelFit!.blocked;

const COVERED = 'blocked:la-front[0]';
const clear: Issues = [[], []];

describe('an estimated barrel whose muzzle is covered', () => {
  it('is marked when the table length uncovers it', () => {
    const got = mark(estimate, [[COVERED], []], clear);
    expect(flagOf(got)).toBe(true);
    expect(got.issues).toEqual([[], []]);
    expect(got.moved).toEqual([]);
  });

  it.each<[string, IBarrelFit, Issues, Issues]>([
    ['nothing covers it', estimate, clear, clear],
    [
      'the table length stays covered on one loadout',
      estimate,
      [[COVERED], [COVERED]],
      [[], [COVERED]],
    ],
    [
      'the table length spoils something else',
      estimate,
      [[COVERED], []],
      [[], ['collision:la-front[0]/lt-front[0]']],
    ],
    [
      'only another gun is covered',
      estimate,
      [['blocked:la-front-2[0]'], []],
      clear,
    ],
    [
      'the fault is of another kind',
      estimate,
      [['floating:la-front[0]'], []],
      clear,
    ],
    [
      'the artist measured it',
      { width: 2, height: 2, front: 3 },
      [[COVERED], []],
      clear,
    ],
  ])('is left alone when %s', (_name, fit, short, long) => {
    const got = mark(fit, short, long);
    expect(flagOf(got)).toBeUndefined();
    expect(got.issues).toEqual(short);
  });

  it('takes the mark of the studio on the board, and only that', () => {
    const marked = { ...estimate, blocked: true as const };
    const got = mark(estimate, [[], []], [[], ['twist:la-front@1']], marked);
    expect(flagOf(got)).toBe(true);
    expect(got.issues).toEqual([[], ['twist:la-front@1']]);
    expect(
      flagOf(mark(estimate, [[COVERED], []], clear, estimate)),
    ).toBeUndefined();
  });
});
