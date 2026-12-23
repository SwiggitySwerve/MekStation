/**
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IChassisHardpointTable } from '../../miniatureHierarchy/hardpoints';
import type { IMiniatureSurface } from '../format';

import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  SeatRole,
  SectionCutMode,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';

const TONNAGE = 65;

function boxMesh(
  group: G,
  material: M,
  lo: readonly [number, number, number],
  hi: readonly [number, number, number],
): IMiniatureSurface {
  const [x0, y0, z0] = lo;
  const [x1, y1, z1] = hi;
  // Closed 12-triangle axis-aligned box with outward unit normals
  const faces: readonly {
    n: readonly [number, number, number];
    v: readonly (readonly [number, number, number])[];
  }[] = [
    {
      n: [1, 0, 0],
      v: [
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x1, y0, z1],
      ],
    },
    {
      n: [-1, 0, 0],
      v: [
        [x0, y1, z0],
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
      ],
    },
    {
      n: [0, 1, 0],
      v: [
        [x0, y1, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
    },
    {
      n: [0, -1, 0],
      v: [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y0, z1],
        [x1, y0, z1],
      ],
    },
    {
      n: [0, 0, 1],
      v: [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
    },
    {
      n: [0, 0, -1],
      v: [
        [x0, y1, z0],
        [x1, y1, z0],
        [x1, y0, z0],
        [x0, y0, z0],
      ],
    },
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  let base = 0;
  for (const f of faces) {
    for (const p of f.v) {
      positions.push(p[0], p[1], p[2]);
      normals.push(f.n[0], f.n[1], f.n[2]);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    base += 4;
  }
  return {
    group,
    material,
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  };
}

function testBodySurfaces(): IMiniatureSurface[] {
  return [
    // Lower pelvis/legs
    boxMesh(G.Lower, M.Frame, [-4, -4, 0], [4, 4, 20]),
    // Upper torso
    boxMesh(G.Upper, M.Armor, [-6, -4, 20], [6, 4, 38]),
    // Separate left arm shell
    boxMesh(G.Upper, M.Armor, [-14, -2, 22], [-8, 2, 36]),
  ];
}

function testTable(): IChassisHardpointTable {
  return {
    version: 1,
    chassisId: 'test-panther',
    source: ChassisSource.PREPARED_BODY,
    configuration: MechConfiguration.BIPED,
    sections: [
      SectionId.PELVIS,
      SectionId.CENTER_TORSO,
      SectionId.HEAD,
      SectionId.LEFT_TORSO,
      SectionId.RIGHT_TORSO,
      SectionId.LEFT_SHOULDER,
      SectionId.LEFT_UPPER_ARM,
      SectionId.LEFT_FOREARM,
      SectionId.LEFT_HAND,
      SectionId.RIGHT_SHOULDER,
      SectionId.RIGHT_UPPER_ARM,
      SectionId.RIGHT_FOREARM,
      SectionId.RIGHT_HAND,
      SectionId.LEFT_HIP,
      SectionId.LEFT_THIGH,
      SectionId.LEFT_SHIN,
      SectionId.LEFT_FOOT,
      SectionId.RIGHT_HIP,
      SectionId.RIGHT_THIGH,
      SectionId.RIGHT_SHIN,
      SectionId.RIGHT_FOOT,
    ],
    joints: [],
    hardpoints: [
      {
        id: 'right-forearm',
        section: SectionId.RIGHT_FOREARM,
        location: MechLocation.RIGHT_ARM,
        facing: HardpointFacing.FRONT,
        group: G.Upper,
        role: SeatRole.PRIMARY,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: 'right-forearm',
          rest: {
            origin: [12, 2, 28],
            forward: [0, 1, 0],
            up: [0, 0, 1],
            scale: 1.5,
          },
        },
        emptyCover: { width: 1.4, height: 1.4, depth: 0.4 },
      },
      {
        id: 'right-forearm-turned',
        section: SectionId.RIGHT_FOREARM,
        location: MechLocation.RIGHT_ARM,
        facing: HardpointFacing.FRONT,
        group: G.Upper,
        role: SeatRole.ALTERNATE,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: 'right-forearm-turned',
          rest: {
            origin: [12, 2, 28],
            forward: [0, 1, 0],
            up: [1, 0, 0],
            scale: 1.5,
          },
        },
      },
      {
        id: 'left-pod',
        section: SectionId.LEFT_UPPER_ARM,
        location: MechLocation.LEFT_ARM,
        facing: HardpointFacing.FRONT,
        group: G.Upper,
        role: SeatRole.PRIMARY,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: 'left-pod',
          rest: {
            origin: [-11, 2, 30],
            forward: [0, 1, 0],
            up: [0, 0, 1],
            scale: 1.0,
          },
        },
        emptyCover: {
          width: 1.6,
          height: 1.6,
          depth: 0.4,
          material: M.Frame,
        },
      },
      {
        id: 'center-clear-only',
        section: SectionId.CENTER_TORSO,
        location: MechLocation.CENTER_TORSO,
        facing: HardpointFacing.FRONT,
        group: G.Upper,
        role: SeatRole.CLEAR_ONLY,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: 'center-clear-only',
          rest: {
            origin: [0, 4, 30],
            forward: [0, 1, 0],
            up: [0, 0, 1],
            scale: 1.0,
          },
        },
      },
      {
        id: 'center-face',
        section: SectionId.CENTER_TORSO,
        location: MechLocation.CENTER_TORSO,
        facing: HardpointFacing.FRONT,
        group: G.Upper,
        role: SeatRole.PRIMARY,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: 'center-face',
          rest: {
            origin: [0, 4, 32],
            forward: [0, 1, 0],
            up: [0, 0, 1],
            scale: 1.2,
          },
        },
      },
    ],
    sectionCuts: [
      {
        section: SectionId.LEFT_UPPER_ARM,
        group: G.Upper,
        mode: SectionCutMode.REMOVE_SHELLS,
        plane: { point: [-7, 0, 28], normal: [-1, 0, 0] },
      },
    ],
  };
}

/** Bore id, barrel width and height, and a multiple of the limb's seat scale. */
type Bore = readonly [
  id: string,
  width: number,
  height: number,
  scale?: number,
];

const GUN_PAIR = [
  ['laser', 'medium-laser', 'Medium Laser'],
  ['mg', 'machine-gun', 'Machine Gun'],
] as const;
const RACK_PAIR = [
  ['rack', 'lrm-15', 'LRM 15'],
  ['gun', 'ac-2', 'AC/2'],
] as const;

/** Mount two weapons on two plain measured bores of the test limb and
 * return each weapon's bore. The weapons never share a bore. */
function tiedBoreSeats(
  weapons: typeof GUN_PAIR | typeof RACK_PAIR,
  bores: readonly [Bore, Bore],
): Record<string, string> {
  const template = testTable();
  const limb = template.hardpoints[0];
  const { anchor } = limb;
  if (anchor.kind !== HardpointAnchorKind.SEAT) throw Error('Expected a seat');
  const hardpoints = bores.map(([id, width, height, scale = 1]) => ({
    ...limb,
    id,
    customOnly: true as const,
    emptyCover: undefined,
    anchor: {
      ...anchor,
      seatId: id,
      rest: { ...anchor.rest, scale: anchor.rest.scale * scale },
    },
    barrelFit: { width, height, front: 1 },
  }));
  const { placements } = assembleCustomMount({
    assetId: 'bores',
    level: 'board',
    bodySurfaces: testBodySurfaces(),
    tonnage: TONNAGE,
    table: { ...template, hardpoints },
    loadout: weapons.map(([instanceId, equipmentId, name]) => ({
      instanceId,
      location: limb.location,
      equipmentId,
      name,
    })),
  });
  const seats = Object.fromEntries(
    placements.map((p) => [p.instanceId, p.hardpointId]),
  );
  expect(Object.keys(seats).sort()).toEqual(weapons.map(([id]) => id).sort());
  expect(new Set(Object.values(seats)).size).toBe(2);
  return seats;
}

describe('assembleCustomMount', () => {
  it('separates two large replacement racks on the outer measured arm sockets before damage', () => {
    const template = testTable();
    const hardpoints = [0.885, 0.528, 0.437].map((scale, i) => ({
      id: 'plug-' + i,
      location: MechLocation.RIGHT_ARM,
      facing: HardpointFacing.FRONT,
      section: SectionId.RIGHT_FOREARM,
      group: G.Upper,
      role: SeatRole.PRIMARY,
      customOnly: true as const,
      anchor: {
        kind: HardpointAnchorKind.SEAT as const,
        seatId: 'plug-' + i,
        rest: {
          origin: [12, 2, 26 + i * 2.27] as const,
          forward: [0, 1, 0] as const,
          up: [0, 0, 1] as const,
          scale,
        },
      },
      barrelFit: { width: 1.8 / scale, height: 1.8 / scale, front: 1 },
    }));
    const loadout = ['a', 'b'].map((instanceId) => ({
      instanceId,
      location: MechLocation.RIGHT_ARM,
      equipmentId: 'mml-9',
      name: 'MML 9',
    }));
    for (const level of ['board', 'studio'] as const) {
      const input = {
        assetId: 'triple',
        level,
        bodySurfaces: testBodySurfaces(),
        tonnage: TONNAGE,
        table: { ...template, hardpoints },
        loadout,
      };
      expect(
        assembleCustomMount(input).placements.map((p) => p.hardpointId),
      ).toEqual(['plug-0', 'plug-2']);
      expect(
        assembleCustomMount({
          ...input,
          omittedSections: [SectionId.RIGHT_FOREARM],
        }).placements,
      ).toEqual([]);
      expect(
        assembleCustomMount({
          ...input,
          loadout: [...loadout, { ...loadout[0], instanceId: 'c' }],
        }).placements.map((p) => p.hardpointId),
      ).toEqual(['plug-0', 'plug-1', 'plug-2']);
    }
  });
  it('reserves the printed launcher and barrel for their matching weapons in either order even across damage', () => {
    const template = testTable();
    const limb = template.hardpoints[0];
    const rack = {
      ...limb,
      id: 'rack',
      podFace: { width: 5, height: 4, front: 0.2 },
      emptyCover: { width: 5, height: 4, depth: 1 },
    };
    const barrel = {
      ...limb,
      id: 'barrel',
      section: SectionId.RIGHT_UPPER_ARM,
      emptyCover: undefined,
      barrelFit: { width: 2, height: 2, front: 5 },
    };
    const gun = {
      instanceId: 'gun',
      location: limb.location,
      equipmentId: 'ac-10',
      name: 'AC/10',
    };
    const missiles = {
      instanceId: 'rack',
      location: limb.location,
      equipmentId: 'lrm-10',
      name: 'LRM 10',
    };
    for (const loadout of [
      [gun, missiles],
      [missiles, gun],
    ]) {
      for (const hardpoints of [
        [rack, barrel],
        [barrel, rack],
      ]) {
        const input = {
          assetId: 'mixed',
          level: 'board' as const,
          bodySurfaces: testBodySurfaces(),
          tonnage: TONNAGE,
          table: {
            ...template,
            source: ChassisSource.GALLERY_CANDIDATE,
            hardpoints,
          },
          loadout,
        };
        const intact = assembleCustomMount(input);
        expect(intact.placements.map((p) => p.instanceId)).toEqual(
          loadout.map((m) => m.instanceId),
        );
        expect(intact.placements.map((p) => p.hardpointId)).toEqual(
          loadout.map((m) => (m === gun ? 'barrel' : 'rack')),
        );
        const damaged = assembleCustomMount({
          ...input,
          omittedSections: [SectionId.RIGHT_FOREARM],
        });
        expect(damaged.placements).toEqual(
          intact.placements.filter((p) => p.instanceId === 'gun'),
        );
        expect(damaged.emptyCovers).toEqual([]);
        const gunOnly = assembleCustomMount({ ...input, loadout: [gun] });
        expect(gunOnly.emptyCovers).toEqual(['rack']);
      }
    }
  });
  it('keeps the matching number of printed wells available for later launchers', () => {
    const template = testTable();
    const limb = template.hardpoints[0];
    const pod = (n: number) => ({
      ...limb,
      id: 'rack-' + n,
      emptyCover: { width: 12, height: 4, depth: 1 },
      podFace: {
        width: 12,
        height: 4,
        front: 0.2,
        profile: {
          outline: [
            [-6, -2],
            [6, -2],
            [6, 2],
            [-6, 2],
          ] as const,
          wells: Array.from({ length: n }, (_, i) => ({
            x: i - (n - 1) / 2,
            z: 0,
            radius: 0.35,
          })),
        },
      },
    });
    const input = {
      assetId: 'mixed',
      level: 'board' as const,
      bodySurfaces: testBodySurfaces(),
      tonnage: TONNAGE,
      table: {
        ...template,
        source: ChassisSource.GALLERY_CANDIDATE,
        hardpoints: [pod(10), pod(5)],
      },
    };
    const missile = (n: number) => ({
      instanceId: String(n),
      location: limb.location,
      equipmentId: 'lrm-' + n,
      name: 'LRM ' + n,
    });
    for (const ratings of [
      [5, 10],
      [15, 10],
      [10, 15],
    ]) {
      const result = assembleCustomMount({
        ...input,
        loadout: ratings.map(missile),
      });
      expect(result.placements.map((p) => p.hardpointId)).toEqual(
        ratings.map((n) => (n === 10 ? 'rack-10' : 'rack-5')),
      );
    }
  });
  it('keeps each gun on its original socket when a distal section is lost', () => {
    const template = testTable();
    const distal = template.hardpoints[0];
    const upper = {
      ...distal,
      id: 'right-upper',
      section: SectionId.RIGHT_UPPER_ARM,
    };
    const base = {
      assetId: 'twin',
      level: 'board' as const,
      bodySurfaces: testBodySurfaces(),
      tonnage: TONNAGE,
      table: { ...template, hardpoints: [distal, upper] },
      loadout: ['gun-a', 'gun-b', 'gun-c'].map((instanceId) => ({
        instanceId,
        location: MechLocation.RIGHT_ARM,
        equipmentId: 'medium-laser',
        name: 'Medium Laser',
      })),
    };
    const intact = assembleCustomMount(base);
    // Two points take two guns; the third is left off and named.
    expect(intact.placements.map((p) => p.hardpointId)).toEqual([
      'right-forearm',
      'right-upper',
    ]);
    expect(intact.leftOff).toEqual(['gun-c']);
    const loss = {
      omittedSections: [SectionId.RIGHT_FOREARM, SectionId.RIGHT_HAND],
    };
    const after = assembleCustomMount({ ...base, ...loss });
    expect(after.placements).toEqual([intact.placements[1]]);
    expect(after.emptyCovers).toEqual([]);
    const onlyDistal = assembleCustomMount({
      ...base,
      ...loss,
      loadout: base.loadout.slice(0, 1),
    });
    expect(onlyDistal.placements).toEqual([]);
    expect(onlyDistal.emptyCovers).toEqual(['right-upper']);
    const rear = assembleCustomMount({
      ...base,
      ...loss,
      table: {
        ...template,
        hardpoints: [{ ...distal, facing: HardpointFacing.REAR }, upper],
      },
      loadout: [{ ...base.loadout[0], isRearMounted: true }],
    });
    expect(rear.placements).toEqual([]);
  });
  it('mounts mixed custom weapons on PRIMARY seats only, skips internal gear and ALTERNATE/CLEAR_ONLY seats, and leaves off a gun with no point', () => {
    const body = testBodySurfaces();
    const table = testTable();

    const result = assembleCustomMount({
      assetId: 'custom-panther',
      level: 'board',
      bodySurfaces: body,
      tonnage: TONNAGE,
      table,
      loadout: [
        {
          instanceId: 'ra-1',
          location: MechLocation.RIGHT_ARM,
          equipmentId: 'ISGaussRifle',
          name: 'Gauss Rifle',
          category: EquipmentCategory.BALLISTIC_WEAPON,
        },
        {
          instanceId: 'ra-2',
          location: MechLocation.RIGHT_ARM,
          equipmentId: 'ISMediumLaser',
          name: 'Medium Laser',
          category: EquipmentCategory.ENERGY_WEAPON,
        },
        {
          instanceId: 'ct-rear',
          location: MechLocation.CENTER_TORSO,
          isRearMounted: true,
          equipmentId: 'ISSmallPulseLaser',
          name: 'Small Pulse Laser',
          category: EquipmentCategory.ENERGY_WEAPON,
        },
        {
          instanceId: 'ct-ammo',
          location: MechLocation.CENTER_TORSO,
          equipmentId: 'ISGaussAmmo',
          name: 'Gauss Ammo',
          category: EquipmentCategory.AMMUNITION,
        },
      ],
    });

    // ALTERNATE 'right-forearm-turned' and CLEAR_ONLY 'center-clear-only' are never selected!
    expect(result.placements).toEqual([
      {
        instanceId: 'ra-1',
        hardpointId: 'right-forearm',
        section: SectionId.RIGHT_FOREARM,
        style: 'gauss.s2',
      },
      // Rear CT weapon fell back to front CT PRIMARY seat ('center-face')
      {
        instanceId: 'ct-rear',
        hardpointId: 'center-face',
        section: SectionId.CENTER_TORSO,
        style: 'pulse.s1',
      },
    ]);

    // The arm has one point, so its second gun is named and not drawn.
    expect(result.leftOff).toEqual(['ra-2']);

    // Unoccupied 'left-pod' received its flush emptyCover; occupied 'right-forearm' did not
    expect(result.emptyCovers).toEqual(['left-pod']);
    expect(result.parts.every((p) => p.assetId === 'custom-panther')).toBe(
      true,
    );

    const singleRa = assembleCustomMount({
      assetId: 'custom-panther',
      level: 'board',
      bodySurfaces: body,
      tonnage: TONNAGE,
      table,
      loadout: [
        {
          instanceId: 'ra-1',
          location: MechLocation.RIGHT_ARM,
          equipmentId: 'ISMediumLaser',
          name: 'Medium Laser',
          category: EquipmentCategory.ENERGY_WEAPON,
        },
      ],
    });
    const doubleRa = assembleCustomMount({
      assetId: 'custom-panther',
      level: 'board',
      bodySurfaces: body,
      tonnage: TONNAGE,
      table,
      loadout: [
        {
          instanceId: 'ra-1',
          location: MechLocation.RIGHT_ARM,
          equipmentId: 'ISMediumLaser',
          name: 'Medium Laser',
          category: EquipmentCategory.ENERGY_WEAPON,
        },
        {
          instanceId: 'ra-2',
          location: MechLocation.RIGHT_ARM,
          equipmentId: 'ISMediumLaser',
          name: 'Medium Laser',
          category: EquipmentCategory.ENERGY_WEAPON,
        },
      ],
    });
    // A second gun is never squeezed onto the same point.
    expect(doubleRa.surfaces).toEqual(singleRa.surfaces);
    expect(doubleRa.leftOff).toEqual(['ra-2']);
  });

  it('names a weapon without a location as left off, and no other equipment', () => {
    const result = assembleCustomMount({
      assetId: 'custom-panther',
      level: 'board',
      bodySurfaces: testBodySurfaces(),
      tonnage: TONNAGE,
      table: testTable(),
      loadout: [
        {
          instanceId: 'loose',
          equipmentId: 'small-laser',
          name: 'Small Laser',
        },
        { instanceId: 'sink', equipmentId: 'heat-sink', name: 'Heat Sink' },
      ],
    });
    expect(result.placements).toEqual([]);
    expect(result.leftOff).toEqual(['loose']);
  });

  it('caps unoccupied emptyCover seats when all weapons are removed', () => {
    const result = assembleCustomMount({
      assetId: 'bare-panther',
      level: 'board',
      bodySurfaces: testBodySurfaces(),
      tonnage: TONNAGE,
      table: testTable(),
      loadout: [],
    });
    expect(result.placements).toEqual([]);
    expect(result.emptyCovers).toEqual(['right-forearm', 'left-pod']);
    expect(result.parts.length).toBeGreaterThan(0);
  });

  it('segments bare body first and omits weapons & emptyCovers on destroyed sections', () => {
    const body = testBodySurfaces();
    const intact = assembleCustomMount({
      assetId: 'panther-dmg',
      level: 'board',
      bodySurfaces: body,
      tonnage: TONNAGE,
      table: testTable(),
      loadout: [
        {
          instanceId: 'la-1',
          location: MechLocation.LEFT_ARM,
          equipmentId: 'ISLRM15',
          name: 'LRM 15',
          category: EquipmentCategory.MISSILE_WEAPON,
        },
        {
          instanceId: 'ra-1',
          location: MechLocation.RIGHT_ARM,
          equipmentId: 'ISPPC',
          name: 'PPC',
          category: EquipmentCategory.ENERGY_WEAPON,
        },
      ],
    });

    const damaged = assembleCustomMount({
      assetId: 'panther-dmg',
      level: 'board',
      bodySurfaces: body,
      tonnage: TONNAGE,
      table: testTable(),
      loadout: [
        {
          instanceId: 'la-1',
          location: MechLocation.LEFT_ARM,
          equipmentId: 'ISLRM15',
          name: 'LRM 15',
          category: EquipmentCategory.MISSILE_WEAPON,
        },
        {
          instanceId: 'ra-1',
          location: MechLocation.RIGHT_ARM,
          equipmentId: 'ISPPC',
          name: 'PPC',
          category: EquipmentCategory.ENERGY_WEAPON,
        },
      ],
      omittedSections: [
        SectionId.LEFT_UPPER_ARM,
        SectionId.LEFT_FOREARM,
        SectionId.LEFT_HAND,
      ],
    });

    // Left arm weapon omitted, right arm weapon kept, omitted left-pod gets NO emptyCover!
    expect(damaged.placements.map((p) => p.instanceId)).toEqual(['ra-1']);
    expect(damaged.emptyCovers).toEqual([]);

    // Left arm body shell was also removed -> fewer triangles than intact
    const tris = (list: readonly IMiniatureSurface[]) =>
      list.reduce((sum, s) => sum + s.indices.length / 3, 0);
    expect(tris(damaged.surfaces)).toBeLessThan(tris(intact.surfaces));
  });
  it('moves a larger gun only into a clearly larger tied bore, never across bores equal to measuring noise', () => {
    const template = testTable();
    const limb = template.hardpoints[0];
    const bore = (id: string, width: number, height: number) => ({
      ...limb,
      id,
      customOnly: true as const,
      emptyCover: undefined,
      anchor: { ...limb.anchor, seatId: id },
      barrelFit: { width, height, front: 1 },
    });
    const laser = {
      instanceId: 'laser',
      location: limb.location,
      equipmentId: 'medium-laser',
      name: 'Medium Laser',
    };
    const mg = {
      instanceId: 'mg',
      location: limb.location,
      equipmentId: 'machine-gun',
      name: 'Machine Gun',
    };
    const seated = (hardpoints: ReturnType<typeof bore>[]) =>
      assembleCustomMount({
        assetId: 'bores',
        level: 'board',
        bodySurfaces: testBodySurfaces(),
        tonnage: TONNAGE,
        table: { ...template, hardpoints },
        loadout: [laser, mg],
      }).placements.map((p) => [p.instanceId, p.hardpointId]);
    // Catapult K3 right-torso bores measured from the artist's print.
    expect(
      seated([
        bore('laser-bore', 1.6455472908, 1.6455470148),
        bore('mg-bore', 1.6455479934, 1.6455532605),
      ]),
    ).toEqual([
      ['laser', 'laser-bore'],
      ['mg', 'mg-bore'],
    ]);
    // JagerMech-like arm: the second bore is more than twice the first.
    expect(
      seated([bore('small-bore', 0.8, 0.8), bore('large-bore', 1.8, 1.8)]),
    ).toEqual([
      ['laser', 'large-bore'],
      ['mg', 'small-bore'],
    ]);
  });
  it('needs a quarter more width and height in body units before a larger gun leaves loadout order', () => {
    const laser = (...second: Bore) =>
      tiedBoreSeats(GUN_PAIR, [['first', 1, 1], second]).laser;
    // The threshold lies between 1.24 and 1.26.
    expect(laser('second', 1.24, 1.24)).toBe('first');
    expect(laser('second', 1.26, 1.26)).toBe('second');
    // Both dimensions must clear it, like the CPLT-H2 board chin pair
    // that is wider by 1.1678 but no taller.
    expect(laser('second', 1.5, 1)).toBe('first');
    expect(laser('second', 1, 1.5)).toBe('first');
    // Each barrel envelope is local to its seat. Compare in body units.
    expect(laser('second', 1, 1, 1.5)).toBe('second');
    expect(laser('second', 1.5, 1.5, 0.5)).toBe('first');
  });
  it('gives a larger rack the main gun bore by the same clearly-larger rule, never across measuring noise', () => {
    // The gun ranks first and takes the first bore. The rack may then
    // claim it only if that bore is clearly larger than its own.
    const rack = (...first: Bore) =>
      tiedBoreSeats(RACK_PAIR, [first, ['second', 1, 1]]).rack;
    // A Catapult-like pair one part in ten million apart, on a seat
    // scale one part in ten million larger.
    expect(rack('first', 1 + 1e-7, 1 + 1e-7, 1 + 1e-7)).toBe('second');
    expect(rack('first', 1, 1, 1.2)).toBe('second');
    expect(rack('first', 1.24, 1.24)).toBe('second');
    expect(rack('first', 1.26, 1.26)).toBe('first');
    expect(rack('first', 1.5, 1)).toBe('second');
    expect(rack('first', 1, 1, 1.5)).toBe('first');
    // JagerMech arm: the rack bore is 2.22 times the gun bore.
    expect(rack('first', 1, 1, 2.22)).toBe('first');
  });
});
