/**
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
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

describe('assembleCustomMount', () => {
  it('mounts mixed custom weapons on PRIMARY seats only, skips internal gear and ALTERNATE/CLEAR_ONLY seats, and fans out overflow', () => {
    const body = testBodySurfaces();
    const table = testTable();

    const result = assembleCustomMount({
      assetId: 'custom-panther',
      level: 'board',
      bodySurfaces: body,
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
      {
        instanceId: 'ra-2',
        hardpointId: 'right-forearm',
        section: SectionId.RIGHT_FOREARM,
        style: 'laser.s2',
      },
      // Rear CT weapon fell back to front CT PRIMARY seat ('center-face')
      {
        instanceId: 'ct-rear',
        hardpointId: 'center-face',
        section: SectionId.CENTER_TORSO,
        style: 'pulse.s1',
      },
    ]);

    // Unoccupied 'left-pod' received its flush emptyCover; occupied 'right-forearm' did not
    expect(result.emptyCovers).toEqual(['left-pod']);
    expect(result.parts.every((p) => p.assetId === 'custom-panther')).toBe(
      true,
    );

    // The original 0.22 centre shift hid most of one gun inside the other.
    // They must occupy disjoint spans within the original seat's width.
    const singleRa = assembleCustomMount({
      assetId: 'custom-panther',
      level: 'board',
      bodySurfaces: body,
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
    const weaponSurfaceSingle = singleRa.surfaces.find(
      (s) => s.group === G.Upper && s.material === M.Weapon,
    )!;
    const weaponSurfaceDouble = doubleRa.surfaces.find(
      (s) => s.group === G.Upper && s.material === M.Weapon,
    )!;
    expect(weaponSurfaceDouble.positions.length).toBe(
      weaponSurfaceSingle.positions.length * 2,
    );
    const x = (positions: Float32Array) =>
      positions.filter((_, i) => i % 3 === 0);
    const single = x(weaponSurfaceSingle.positions);
    const pair = x(weaponSurfaceDouble.positions);
    const first = pair.subarray(0, single.length);
    const second = pair.subarray(single.length);
    expect(Math.max(...first)).toBeLessThan(Math.min(...second));
    expect(Math.min(...first)).toBeGreaterThanOrEqual(Math.min(...single));
    expect(Math.max(...second)).toBeLessThanOrEqual(Math.max(...single));
  });

  it('caps unoccupied emptyCover seats when all weapons are removed', () => {
    const result = assembleCustomMount({
      assetId: 'bare-panther',
      level: 'board',
      bodySurfaces: testBodySurfaces(),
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
});
