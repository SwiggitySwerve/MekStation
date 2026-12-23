/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  type IChassisHardpointTable,
  type ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import {
  SECTION_TREE,
  SectionId,
  sectionSubtree,
} from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';

const TONNAGE = 65;

const location = MechLocation.RIGHT_ARM;

function rack(openings: number, i: number): ISeatHardpoint {
  const id = 'rack-' + i;
  return {
    id,
    group: MechPartGroup.Upper,
    location,
    section:
      openings === 10 ? SectionId.RIGHT_FOREARM : SectionId.RIGHT_UPPER_ARM,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { ...IDENTITY_FRAME, origin: [12, 0, 30 + i * 5] },
    },
    emptyCover: { width: 12, height: 4, depth: 1 },
    podFace: {
      width: 12,
      height: 4,
      front: 0.9,
      profile: {
        outline: [
          [-6, -2],
          [6, -2],
          [6, 2],
          [-6, 2],
        ],
        wells: Array.from({ length: openings }, (_, j) => ({
          x: (j - (openings - 1) / 2) * 0.72,
          z: 0,
          radius: 0.3,
        })),
      },
    },
  };
}

function input(openings: number[], names: string[]) {
  const table: IChassisHardpointTable = {
    version: 1,
    chassisId: 'launcher-bays',
    configuration: MechConfiguration.BIPED,
    source: ChassisSource.GALLERY_CANDIDATE,
    sections: SECTION_TREE.map((s) => s.id),
    joints: [],
    hardpoints: openings.map(rack),
  };
  expect(hardpointTableErrors(table)).toEqual([]);
  return {
    assetId: table.chassisId,
    table,
    level: 'board' as const,
    bodySurfaces: [],
    tonnage: TONNAGE,
    loadout: names.map((name, i) => ({
      instanceId: String(i),
      name,
      equipmentId: name.toLowerCase().replace(' ', '-'),
      location,
    })),
  };
}

it('reserves every matching plate before a second LRM takes an unmatched plate', () => {
  const request = input([5, 10, 15], ['LRM 5', 'LRM 5', 'LRM 10']);
  const intact = assembleCustomMount(request);
  expect(intact.placements.map((p) => p.hardpointId)).toEqual([
    'rack-0',
    'rack-2',
    'rack-1',
  ]);
  const damaged = assembleCustomMount({
    ...request,
    omittedSections: sectionSubtree(SectionId.RIGHT_FOREARM),
  });
  expect(damaged.placements).toEqual(intact.placements.slice(0, 2));
  expect(damaged.emptyCovers).toEqual([]);
});

it('reserves by opening count across launcher types while keeping caller order on ties', () => {
  for (const pair of [
    ['MML 5', 'LRM 5'],
    ['LRM 5', 'MML 5'],
  ]) {
    for (let i = 0; i < 3; i++) {
      const names = pair.slice();
      names.splice(i, 0, 'LRM 10');
      const result = assembleCustomMount(input([10, 5, 15], names));
      const seats = ['rack-1', 'rack-2'];
      seats.splice(i, 0, 'rack-0');
      expect(result.placements.map((p) => p.hardpointId)).toEqual(seats);
      expect(result.placements.map((p) => p.instanceId)).toEqual([
        '0',
        '1',
        '2',
      ]);
      expect(result.placements[i].style).toBe('missile.lrm.s2.r10');
      expect(result.placements[names.indexOf('MML 5')].style).toBe(
        'missile.mml.s1.r5',
      );
    }
  }
});

it('keeps the barrel for a gun when launcher matches are exhausted', () => {
  const request = input([5, 10], ['LRM 5', 'LRM 5', 'LRM 10', 'Medium Laser']);
  const barrel = {
    ...rack(1, 2),
    podFace: undefined,
    emptyCover: undefined,
    barrelFit: { width: 2, height: 2, front: 6 },
  };
  const table = {
    ...request.table,
    hardpoints: [...request.table.hardpoints, barrel],
  };
  expect(hardpointTableErrors(table)).toEqual([]);
  const fitted = assembleCustomMount({ ...request, table });
  expect(fitted.placements.map((p) => [p.instanceId, p.hardpointId])).toEqual([
    ['0', 'rack-0'],
    ['2', 'rack-1'],
    ['3', 'rack-2'],
  ]);
  expect(fitted.leftOff).toEqual(['1']);
});

it('keeps table order on equal matches and spreads overflow across all available seats', () => {
  const place = (counts: number[], names: string[]) =>
    assembleCustomMount(input(counts, names)).placements.map(
      (p) => p.hardpointId,
    );
  expect(place([5, 10, 5], ['LRM 5', 'LRM 5', 'LRM 10'])).toEqual([
    'rack-0',
    'rack-2',
    'rack-1',
  ]);
  const short = assembleCustomMount(
    input([5, 10], ['LRM 5', 'LRM 5', 'LRM 10']),
  );
  expect(short.placements.map((p) => [p.instanceId, p.hardpointId])).toEqual([
    ['0', 'rack-0'],
    ['2', 'rack-1'],
  ]);
  expect(short.leftOff).toEqual(['1']);
  expect(place([5, 10], ['LRM 15', 'LRM 20', 'LRM 15'])).toEqual([
    'rack-0',
    'rack-1',
  ]);
});
