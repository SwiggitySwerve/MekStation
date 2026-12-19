/** @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md */
import type { IEquippedPart } from '@/components/gameplay/miniatureWorkshop/loadout/equippedModel';

import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { STUDY } from '@/components/gameplay/miniatureWorkshop/recipe';
import { studyBuilders } from '@/components/gameplay/miniatureWorkshop/voxelStudies/registry';
import { scaleMechParts } from '@/components/gameplay/tabletop/mechKit';
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '@/components/gameplay/tabletop/mechKitParts';
import {
  MechPosture,
  measureMechModelBounds,
} from '@/components/gameplay/tabletop/mechMesh';

import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { boardScale, boardScaleFactor } from '../boardScale';

/** Screen limits over six facings, in map units. The diagonal neighbours sit
 * at screen x +/-60 and the largest plinth radius is 25.6, so 34.4 keeps
 * their bases clear. The top matches the generic assault kit being replaced;
 * the hex behind sits at y -52.7 and its model rises above that. */
const SCREEN_TOP = 59.6;
const SCREEN_SIDE = 34.4;

function sculpt(referenceId: string): readonly IMechPart[] {
  const build = studyBuilders.get(referenceId);
  if (!build) throw new Error('No study ' + referenceId);
  // Gallery fittings include the arm and shoulder weapons.
  return build(true);
}

function screen(parts: readonly IMechPart[]) {
  let top = 0;
  let halfWidth = 0;
  for (let headingSteps = 0; headingSteps < 6; headingSteps++) {
    const b = measureMechModelBounds(
      parts,
      { headingSteps, twistSteps: 0, posture: MechPosture.Standing },
      projectTabletopVertex,
    );
    top = Math.max(top, -b.minY);
    halfWidth = Math.max(halfWidth, -b.minX, b.maxX);
  }
  return { top, halfWidth };
}

const height = (parts: readonly IMechPart[]) =>
  Math.max(...parts.map((p) => p.center[2] + p.size[2] / 2));

describe('boardScale', () => {
  const mounted: IEquippedPart = {
    id: 'gun',
    material: MechPartMaterial.Weapon,
    group: MechPartGroup.Upper,
    center: [6, 4, 30],
    size: [2, 9, 2],
    bevel: 0.5,
    pitch: -12,
    roll: 3,
    yaw: 7,
    mount: { instanceId: 'm1', equipmentId: 'medium-laser', name: 'ML' },
    section: SectionId.LEFT_UPPER_ARM,
    hardpointId: 'left-arm/front',
  };
  const foot: IMechPart = {
    id: 'foot',
    material: MechPartMaterial.Frame,
    group: MechPartGroup.Lower,
    center: [0, 0, 1.5],
    size: [6, 9, 3],
    bevel: 1,
    section: SectionId.LEFT_FOOT,
  };

  it('applies the shared kit transform with the tonnage factor and preserves section and hardpointId', () => {
    const input: readonly IEquippedPart[] = [mounted, foot];
    for (const tonnage of [20, 55, 100]) {
      const scaled = boardScale(input, tonnage);
      expect(scaled).toEqual(scaleMechParts(input, boardScaleFactor(tonnage)));
      expect(scaled[0]!.section).toBe(SectionId.LEFT_UPPER_ARM);
      expect(scaled[0]!.hardpointId).toBe('left-arm/front');
      expect(scaled[1]!.section).toBe(SectionId.LEFT_FOOT);
    }
  });

  it('keeps identity, mounts, articulation, tilt and proportions', () => {
    const input = [mounted, foot] as const;
    const snapshot = JSON.stringify(input);
    const [gun, base] = boardScale(input, 85) as [IEquippedPart, IMechPart];
    const s = boardScaleFactor(85);
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(gun.mount).toBe(mounted.mount);
    expect(gun).toMatchObject({ id: 'gun', group: MechPartGroup.Upper });
    expect(base.group).toBe(MechPartGroup.Lower);
    expect([gun.pitch, gun.roll, gun.yaw]).toEqual([-12, 3, 7]);
    // The base centre is the pivot: it stays on the origin and the ground.
    expect(base.center[0]).toBe(0);
    expect(base.center[2] - base.size[2] / 2).toBeCloseTo(0, 12);
    for (let axis = 0; axis < 3; axis++) {
      expect(gun.center[axis]! / mounted.center[axis]!).toBeCloseTo(s, 12);
      expect(gun.size[axis]! / mounted.size[axis]!).toBeCloseTo(s, 12);
    }
    expect(gun.bevel / mounted.bevel).toBeCloseTo(s, 12);
  });

  it('steps up with every five tons and gives assaults more heft', () => {
    let previous = 0;
    for (let tonnage = 10; tonnage <= 200; tonnage += 5) {
      const factor = boardScaleFactor(tonnage);
      expect(factor).toBeGreaterThan(previous * (tonnage <= 100 ? 1.01 : 1));
      previous = factor;
    }
    expect(boardScaleFactor(100) / boardScaleFactor(20)).toBeGreaterThan(1.35);
  });

  it('rejects a tonnage that cannot size a body', () => {
    for (const tonnage of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => boardScaleFactor(tonnage)).toThrow(RangeError);
    }
  });

  it('keeps fitted sculpts inside the replaced kit envelope', () => {
    const atlas = boardScale(sculpt(STUDY.atlas), 100);
    const marauder = boardScale(sculpt(STUDY.marauder), 75);
    const locust = boardScale(sculpt(STUDY.locust), 20);
    for (const parts of [atlas, marauder, locust]) {
      const { top, halfWidth } = screen(parts);
      expect(top).toBeLessThanOrEqual(SCREEN_TOP);
      expect(halfWidth).toBeLessThanOrEqual(SCREEN_SIDE);
    }
    expect(height(atlas)).toBeGreaterThan(52);
    expect(height(atlas) / height(locust)).toBeGreaterThan(1.7);
    expect(height(marauder)).toBeGreaterThan(height(locust));
  });
});
