/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  HEEL_INSET,
  SectionCutMode,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SECTION_TREE,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { seatContact } from '../gallery/seats';
import { fitShoulderBrackets } from '../gallery/shoulderBrackets';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function bareShoulders() {
  const surfaces = [G.Upper, G.Lower].map((group) => {
    const mesh = new BoxGeometry(24, 8, 25).translate(
      0,
      0,
      group === G.Upper ? 37.5 : 12.5,
    );
    return {
      group,
      material: M.Armor,
      positions: Float32Array.from(mesh.getAttribute('position').array),
      normals: Float32Array.from(mesh.getAttribute('normal').array),
      indices: Uint32Array.from(mesh.getIndex()!.array),
    };
  });
  const geometry = {
    configuration: C.BIPED,
    rigid: false,
    waist: 50,
    cockpit: [0, 4, 75, 4, 2] as const,
    sections: SECTION_TREE.map((n) => n.id),
  };
  const left = L.LEFT_TORSO,
    right = L.RIGHT_TORSO;
  const cuts = [-1, 1].map(
    (sign): ISectionCut => ({
      section: sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [sign * 4, 0, 0], normal: [sign, 0, 0] },
    }),
  );
  const seats = cuts.map(({ section }, i): ISeatHardpoint => {
    const id = i ? 'rt-front' : 'lt-front';
    return {
      id,
      section,
      location: i ? right : left,
      facing: HardpointFacing.FRONT,
      group: G.Upper,
      anchor: {
        kind: HardpointAnchorKind.SEAT,
        seatId: id,
        rest: { ...IDENTITY_FRAME, origin: [i ? 8 : -8, 4 - HEEL_INSET, 38] },
      },
    };
  });
  const rack = {
    instanceId: 'right',
    location: right,
    equipmentId: 'lrm-5',
    name: 'LRM 5',
    isRearMounted: false,
  };
  const opposite = { ...rack, instanceId: 'left', location: left };
  const guns = ['a', 'b'].map((instanceId) => ({
    ...rack,
    instanceId,
    equipmentId: 'machine-gun',
    name: 'Machine Gun',
  }));
  return { surfaces, geometry, cuts, seats, rack, opposite, guns };
}

it('requires matching opposite launchers and both real armor patches before splitting a bare bracket', () => {
  const { surfaces, geometry, cuts, seats, rack, opposite, guns } =
    bareShoulders();
  const stock = [rack, opposite, ...guns];
  const input = { surfaces, geometry, cuts, seats, stock, paired: [] };
  const fitted = fitShoulderBrackets(input);
  expect(fitted.slice(0, 2)).toEqual(seats);
  expect(fitted).toHaveLength(4);
  for (const invalid of [
    [rack, ...guns],
    [rack, { ...opposite, isRearMounted: true }, ...guns],
    [rack, { ...opposite, name: 'LRM 10', equipmentId: 'lrm-10' }, ...guns],
    [rack, opposite, guns[0]],
    [rack, opposite, { ...rack, instanceId: 'duplicate' }, ...guns],
  ])
    expect(fitShoulderBrackets({ ...input, stock: invalid })).toEqual(seats);
  const other: ISectionCut = {
    ...cuts[1],
    section: S.RIGHT_UPPER_ARM,
    plane: { point: [0, 0, 36], normal: [0, 0, -1] },
  };
  expect(fitShoulderBrackets({ ...input, cuts: [...cuts, other] })).toEqual(
    seats,
  );
  expect(fitShoulderBrackets({ ...input, seats: fitted })).toEqual(fitted);
});

it('keeps a matched opposite bank together when one reference or its bare plug is missing', () => {
  const { surfaces, geometry, cuts, seats, rack, guns } = bareShoulders();
  const [left, right] = seats;
  const raised = {
    ...right,
    podFace: { width: 5, height: 6, front: 1 },
    emptyCover: { width: 5, height: 6, depth: 1 },
    anchor: {
      ...right.anchor,
      rest: { ...IDENTITY_FRAME, origin: [8, 4 - HEEL_INSET, 47] as const },
    },
  };
  const trim = {
    kind: 'trim' as const,
    location: right.location,
    rear: false,
    center: seatContact(raised),
    width: 5,
    height: 6,
    reach: 1,
    openings: 5,
    removedTriangles: 8,
    capTriangles: 2,
  };
  const bank = [...guns, { ...guns[0], instanceId: 'c' }];
  const stock = [
    rack,
    ...bank,
    ...bank.map((m) => ({
      ...m,
      instanceId: 'left-' + m.instanceId,
      location: left.location,
    })),
  ];
  const input = { surfaces, geometry, cuts, stock, paired: [trim] };
  const fitted = fitShoulderBrackets({ ...input, seats: [raised] });
  expect(fitted).toHaveLength(4);
  const {
    origin: [x, y, z],
    scale,
  } = fitted[1].anchor.rest;
  const peer = {
    ...left,
    anchor: {
      ...left.anchor,
      rest: { ...IDENTITY_FRAME, origin: [-x, y, z] as const, scale },
    },
  };
  const plugs = [peer, raised];
  const both = fitShoulderBrackets({ ...input, seats: plugs });
  expect(both.slice(0, 5)).toEqual([peer, ...fitted]);
  expect(both.slice(5).map((s) => s.id)).toEqual(['lt-front-2', 'lt-front-3']);
  expect(
    fitShoulderBrackets({
      ...input,
      seats: plugs,
      reference: both.slice(0, -1),
    }),
  ).toEqual([peer, ...fitted]);
  const reserved = { ...peer, emptyCover: raised.emptyCover };
  expect(fitShoulderBrackets({ ...input, seats: [reserved, raised] })).toEqual([
    reserved,
    ...fitted,
  ]);
  expect(
    fitShoulderBrackets({
      ...input,
      seats: plugs,
      paired: [trim, { ...trim, location: left.location }],
    }),
  ).toEqual([peer, ...fitted]);
});

it('keeps a proven bare bracket wherever the opposite plug now stands', () => {
  const { surfaces, geometry, cuts, seats, rack, opposite, guns } =
    bareShoulders();
  const stock = [rack, opposite, ...guns];
  const input = { surfaces, geometry, cuts, seats, stock, paired: [] };
  const reference = fitShoulderBrackets(input);
  const [left, right] = seats;
  const moved = {
    ...left,
    anchor: {
      ...left.anchor,
      rest: {
        ...IDENTITY_FRAME,
        origin: [-8, 4 - HEEL_INSET, 41] as const,
      },
    },
  };
  const plugs = [moved, right];
  expect(fitShoulderBrackets({ ...input, seats: plugs })).toEqual(plugs);
  expect(
    fitShoulderBrackets({ ...input, seats: plugs, reference: seats }),
  ).toEqual(plugs);
  const kept = fitShoulderBrackets({ ...input, seats: plugs, reference });
  expect(kept.map((s) => s.id)).toEqual(reference.map((s) => s.id));
  expect(kept.slice(0, 2)).toEqual(plugs);
});

it('keeps a proven opposite bank when its plug has moved', () => {
  const { surfaces, geometry, cuts, seats, rack, guns } = bareShoulders();
  const [left, right] = seats;
  const raised = {
    ...right,
    podFace: { width: 5, height: 6, front: 1 },
    emptyCover: { width: 5, height: 6, depth: 1 },
    anchor: {
      ...right.anchor,
      rest: { ...IDENTITY_FRAME, origin: [8, 4 - HEEL_INSET, 47] as const },
    },
  };
  const trim = {
    kind: 'trim' as const,
    location: right.location,
    rear: false,
    center: seatContact(raised),
    width: 5,
    height: 6,
    reach: 1,
    openings: 5,
    removedTriangles: 8,
    capTriangles: 2,
  };
  const bank = [...guns, { ...guns[0], instanceId: 'c' }];
  const stock = [
    rack,
    ...bank,
    ...bank.map((m) => ({
      ...m,
      instanceId: 'left-' + m.instanceId,
      location: left.location,
    })),
  ];
  const input = { surfaces, geometry, cuts, stock, paired: [trim] };
  const fitted = fitShoulderBrackets({ ...input, seats: [raised] });
  const {
    origin: [x, y, z],
    scale,
  } = fitted[1].anchor.rest;
  const at = (height: number) => ({
    ...left,
    anchor: {
      ...left.anchor,
      rest: {
        ...IDENTITY_FRAME,
        origin: [-x, y, height] as const,
        scale,
      },
    },
  });
  const reference = fitShoulderBrackets({ ...input, seats: [at(z), raised] });
  const plugs = [at(z + scale / 2), raised];
  expect(fitShoulderBrackets({ ...input, seats: plugs })).toEqual([
    plugs[0],
    ...fitted,
  ]);
  expect(
    fitShoulderBrackets({ ...input, seats: plugs, reference }).map((s) => s.id),
  ).toEqual(reference.map((s) => s.id));
});

async function measure(id: string) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const { record } = await prepareBody(job, recipes, directory, false);
  expect(record.approved).toBe(false);
  expect(record.checks).toMatchObject({
    custom: true,
    sections: true,
    registration: true,
  });
  expect(record.variants.length).toBeGreaterThan(0);
  await expectListedGaps(record);
  return { record, sizing: { tonnage: job.body.tonnage } };
}

itWithModels(
  'keeps the Warhammer SRM on its whole shoulder face and fits both banks of guns separately',
  async () => {
    const { record, sizing } = await measure('warhammer-whm-6r');
    for (const detail of [MountLevel.Studio, MountLevel.Board]) {
      const level = record.levels[detail];
      const rack = level.removals.find((r) => r.location === L.RIGHT_TORSO)!;
      expect(rack.openings).toBe(6);
      const shots = level.stockPlacements.filter(
        (p) => p.section === S.RIGHT_TORSO,
      );
      expect(shots).toHaveLength(4);
      expect(new Set(shots.map((p) => p.hardpointId)).size).toBe(4);
      const launcher = shots.find((p) => p.instanceId.includes('srm-6'))!;
      const face = level.table.hardpoints.find(
        (s) => s.id === launcher.hardpointId,
      )!;
      expect(face.podFace!.width * face.anchor.rest.scale).toBeCloseTo(
        rack.width,
        5,
      );
      const report = record.alignment.find(
        (r) => r.level === detail && r.instanceId === launcher.instanceId,
      )!;
      expect(report.width).toBeCloseTo(rack.width, 2);
      expect(report.height).toBeCloseTo(rack.height, 2);
      for (const gun of shots.filter((p) => p !== launcher)) {
        const seat = level.table.hardpoints.find(
          (s) => s.id === gun.hardpointId,
        )!;
        expect(seat.podFace).toBeUndefined();
        expect(seatContact(seat)[2]).toBeLessThan(
          rack.center[2] - rack.height / 2,
        );
      }
      expect(level.warnings).toContain(
        'strip-unresolved:Right Torso:front:0/3',
      );
      const left = level.stockPlacements.filter(
        (p) => p.section === S.LEFT_TORSO,
      );
      expect(left).toHaveLength(3);
      expect(new Set(left.map((p) => p.hardpointId)).size).toBe(3);
      const bank = level.table.hardpoints.filter(
        (s) =>
          s.location === L.LEFT_TORSO && s.facing === HardpointFacing.FRONT,
      );
      expect(bank.map((s) => s.id)).toEqual([
        'lt-front',
        'lt-front-2',
        'lt-front-3',
        'lt-front-4',
      ]);
      for (const gun of left) {
        const seat = bank.find((s) => s.id === gun.hardpointId)!;
        expect(seat.section).toBe(S.LEFT_TORSO);
        expect(seatContact(seat)[2]).toBeLessThan(
          rack.center[2] - rack.height / 2,
        );
        const other = shots.find((p) => p.style === gun.style)!;
        const extent = (id: string) =>
          record.alignment.find(
            (r) => r.level === detail && r.instanceId === id,
          )!;
        const fit = extent(gun.instanceId);
        const peer = extent(other.instanceId);
        expect(fit.issue).toContain('Original axis unmeasured');
        expect(fit.width).toBeGreaterThanOrEqual((2 * peer.width!) / 3);
        expect(fit.depth).toBeGreaterThanOrEqual((2 * peer.depth!) / 3);
        if (seat.barrelFit?.estimated) {
          // Each estimated housing is drawn at its table width.
          const table = (style: typeof gun.style) =>
            gunExtents(style, detail, sizing).width;
          expect(fit.width).toBeCloseTo(table(gun.style), 4);
          expect(peer.width).toBeCloseTo(table(other.style), 4);
          expect(fit.depth).toBeCloseTo(peer.depth!, 4);
        } else {
          const opposite = level.table.hardpoints.find(
            (s) => s.id === other.hardpointId,
          )!;
          // A seat moved off its mirrored place to clear a neighbor carries
          // no issue in any variant. The board takes the studio's moves.
          const moved = [seat.id, opposite.id].filter(
            (id) =>
              level.moved.includes(id) ||
              record.levels.studio.moved.includes(id),
          );
          if (moved.length) {
            expect(moved).toEqual(['rt-front-3']);
            // Its place, on both levels: inboard of the mirrored seat, above it.
            [6.2156, 4.9843, 40.6406].forEach((v, i) =>
              expect(seatContact(opposite)[i]).toBeCloseTo(v, 3),
            );
            const issues = record.variants.flatMap((v) => v[detail]);
            expect(
              issues.filter((issue) =>
                issue.split(/[^\w-]+/).some((word) => moved.includes(word)),
              ),
            ).toEqual([]);
          } else {
            const [x, y, z] = seatContact(seat);
            const [rx, ry, rz] = seatContact(opposite);
            expect(rx).toBeCloseTo(-x, 4);
            expect(rz).toBeCloseTo(z, 4);
            expect(Math.abs(ry - y)).toBeLessThan(0.05);
          }
          expect(fit.width).toBeCloseTo(peer.width!, 4);
          expect(fit.depth).toBeCloseTo(peer.depth!, 4);
        }
      }
      expect(level.warnings).toContain('strip-unresolved:Left Torso:front:0/3');
    }
  },
  120000,
);

itWithModels(
  'fits equal Raptor launchers on opposite armor and keeps the machine guns clear without inventing printed bores',
  async () => {
    const { record } = await measure('raptor-rtx1-o');
    expect(record.checks.paired).toBe(0);
    for (const detail of ['studio', 'board'] as const) {
      const level = record.levels[detail];
      const shots = level.stockPlacements.filter(
        (p) => p.section === S.RIGHT_TORSO,
      );
      expect(shots).toHaveLength(3);
      expect(new Set(shots.map((p) => p.hardpointId)).size).toBe(3);
      const reports = record.alignment.filter(
        (r) => r.level === detail && r.style === 'LRM 5',
      );
      const left = reports.find((r) => r.seat === 'lt-front')!;
      const right = reports.find((r) => r.seat === 'rt-front')!;
      expect(right.width).toBeCloseTo(left.width!, 4);
      expect(right.height).toBeCloseTo(left.height!, 4);
      expect(right.depth).toBeCloseTo(left.depth!, 4);
      expect(right.issue).toContain('Original axis unmeasured');
      const z = shots.map((p) => {
        const seat = level.table.hardpoints.find(
          (s) => s.id === p.hardpointId,
        )!;
        expect(seat.podFace).toBeUndefined();
        return seatContact(seat)[2];
      });
      expect(z[0]).toBeGreaterThan(Math.min(...z));
      expect(z[0]).toBeLessThan(Math.max(...z));
    }
  },
  120000,
);
