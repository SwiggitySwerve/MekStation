/**
 * The longer heel behind a gun which is wider than the armor under it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IMiniatureSurface } from '../format';

import { validateSeatGeometry } from '../../miniatureHierarchy/hardpointGeometry';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { seatHardware } from '../seatHardware';
import { surfaceDigest } from '../surfaces';
import { LEVELS } from '../weaponGeometry';

const sizing = { tonnage: 40 };
/** A seat which faces to the side, so body axes are not seat axes. */
const forward = [0.6, 0.8, 0] as const;
const bare: ISeatHardpoint = {
  id: 'chest',
  section: SectionId.LEFT_TORSO,
  location: L.LEFT_TORSO,
  facing: HardpointFacing.FRONT,
  group: G.Upper,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'chest',
    rest: { origin: [-6, 2, 38], forward, up: [0, 0, 1], scale: 1.6 },
  },
};
const heeled = { ...bare, heelDepth: 0.75 };

/** The extent of a mesh along the bore. */
function along(mesh: readonly IMiniatureSurface[]) {
  const values = mesh.flatMap(({ positions: p }) =>
    Array.from(
      { length: p.length / 3 },
      (_, i) => p[i * 3] * forward[0] + p[i * 3 + 1] * forward[1],
    ),
  );
  return [Math.min(...values), Math.max(...values)] as const;
}

/** The corners of a mesh at one distance along the bore, seen along it. */
function corners(mesh: readonly IMiniatureSurface[], at: number) {
  const found = new Set<string>();
  for (const { positions: p } of mesh)
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i] * forward[0] + p[i + 1] * forward[1] - at) > 1e-4)
        continue;
      const across = p[i] * forward[1] - p[i + 1] * forward[0];
      found.add(across.toFixed(3) + ' ' + p[i + 2].toFixed(3));
    }
  return Array.from(found).sort();
}

describe.each(LEVELS)('longer heel on %s', (level) => {
  const draw = (seat: ISeatHardpoint) =>
    seatHardware(seat, ['laser.s2'], level, sizing);

  it('carries the outline of the back straight into the armor', () => {
    const plain = draw(bare);
    const got = draw(heeled);
    expect(plain.supports).toEqual([]);
    expect(got.supports).toHaveLength(1);
    // The gun keeps its size and place.
    expect(surfaceDigest(got.weapons[0])).toBe(surfaceDigest(plain.weapons[0]));
    const [back] = along(plain.weapons[0]);
    const [deep, front] = along(got.supports);
    expect(front).toBeCloseTo(back, 4);
    expect(deep).toBeCloseTo(back - 0.75, 4);
    // Its rear face has the corners of the gun's back, less the center one
    // of the fan, which the gun has and the outline does not need.
    const outline = corners(plain.weapons[0], back);
    const rear = corners(got.supports, deep);
    expect(outline).toHaveLength(9);
    expect(rear).toHaveLength(9);
    expect(rear).toEqual(outline);
  });

  it('is not drawn for an empty seat', () => {
    expect(seatHardware(heeled, [], level, sizing).supports).toEqual([]);
  });
});

it('goes with its section', () => {
  const build = (
    seat: ISeatHardpoint,
    omittedSections: readonly SectionId[] = [],
  ) =>
    assembleCustomMount({
      assetId: 'probe',
      level: 'studio',
      bodySurfaces: [],
      table: {
        version: 1,
        chassisId: 'probe',
        source: ChassisSource.GALLERY_CANDIDATE,
        configuration: MechConfiguration.BIPED,
        sections: Object.values(SectionId),
        joints: [],
        hardpoints: [seat],
      },
      loadout: [
        {
          instanceId: 'a',
          equipmentId: 'medium-laser',
          name: 'Medium Laser',
          location: L.LEFT_TORSO,
        },
      ],
      tonnage: 40,
      omittedSections,
    }).surfaces;

  expect(surfaceDigest(build(heeled))).not.toBe(surfaceDigest(build(bare)));
  expect(build(heeled, [SectionId.LEFT_TORSO])).toEqual([]);
});

it('takes only a positive depth', () => {
  const errors = (heelDepth: unknown) => {
    const out: string[] = [];
    validateSeatGeometry({ ...bare, heelDepth }, 'chest', out);
    return out;
  };
  expect(errors(0.75)).toEqual([]);
  for (const bad of [0, -1, Infinity, '1', null])
    expect(errors(bad)).toEqual([
      'chest: heelDepth must be a positive finite number',
    ]);
});
