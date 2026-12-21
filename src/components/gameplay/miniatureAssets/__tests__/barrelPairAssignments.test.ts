/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type IChassisHardpointTable,
  type ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import {
  SECTION_TREE,
  SectionId as S,
  sectionSubtree,
} from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { seatHardware } from '../seatHardware';
import { merge, surfaceDigest } from '../surfaces';
import { LEVELS } from '../weaponGeometry';

const location = L.LEFT_ARM;
function socket(
  id: string,
  scale: number,
  size: number,
  z: number,
): ISeatHardpoint {
  return {
    id,
    location,
    section: S.LEFT_UPPER_ARM,
    group: G.Upper,
    facing: HardpointFacing.FRONT,
    customOnly: true,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { ...IDENTITY_FRAME, origin: [-17, 12, z], scale },
    },
    barrelFit: { width: size, height: size, front: 5 },
  };
}

// The larger physical collar has smaller dimensions in its local coordinates.
const large = socket('lower', 1.17, 3.66, 43);
const small = socket('upper', 0.49, 3.91, 46.2);
const lrm = {
  instanceId: 'rack',
  name: 'LRM 15',
  equipmentId: 'lrm-15',
  location,
};
const ac2 = { instanceId: 'gun', name: 'AC/2', equipmentId: 'ac-2', location };
const ac5 = { instanceId: 'main', name: 'AC/5', equipmentId: 'ac-5', location };

function input(hardpoints: ISeatHardpoint[], loadout = [lrm, ac2]) {
  const table: IChassisHardpointTable = {
    version: 1,
    chassisId: 'paired-arm',
    configuration: MechConfiguration.BIPED,
    source: ChassisSource.GALLERY_CANDIDATE,
    sections: SECTION_TREE.map((s) => s.id),
    joints: [],
    hardpoints,
  };
  return {
    assetId: table.chassisId,
    level: LEVELS[0],
    table,
    bodySurfaces: [],
    loadout,
  };
}

describe('mixed replacements on two measured bores', () => {
  it.each(LEVELS)(
    'fits the larger launcher and smaller gun on %s regardless of request and table order',
    (level) => {
      for (const seats of [
        [large, small],
        [small, large],
      ]) {
        const expected = merge(
          seats.flatMap((seat) =>
            seatHardware(
              seat,
              [seat === large ? 'missile.lrm.s2.r15' : 'autocannon.s1.r2'],
              level,
            ).weapons.flat(),
          ),
        );
        for (const mounts of [
          [lrm, ac2],
          [ac2, lrm],
        ]) {
          const data = { ...input(seats, mounts), level };
          const result = assembleCustomMount(data);
          expect(
            result.placements.map((p) => [p.instanceId, p.hardpointId]),
          ).toEqual(
            mounts.map((m) => [m.instanceId, m === lrm ? 'lower' : 'upper']),
          );
          expect(surfaceDigest(result.surfaces)).toBe(surfaceDigest(expected));
          expect(
            assembleCustomMount({
              ...data,
              omittedSections: sectionSubtree(S.RIGHT_TORSO),
            }).placements,
          ).toEqual(result.placements);
          const lost = assembleCustomMount({
            ...data,
            omittedSections: sectionSubtree(S.LEFT_TORSO),
          });
          expect(lost.placements).toEqual([]);
          expect(lost.surfaces).toHaveLength(0);
        }
      }
    },
  );

  it('preserves original gun order, same-size ties, shared sockets and spare bores', () => {
    const seats = [large, small];
    const ids = (request: ReturnType<typeof input>) =>
      assembleCustomMount(request).placements.map((p) => p.hardpointId);
    expect(ids(input(seats, [ac5, ac2]))).toEqual(['lower', 'upper']);
    expect(
      ids(input(seats, [{ ...lrm, name: 'LRM 5', equipmentId: 'lrm-5' }, ac2])),
    ).toEqual(['upper', 'lower']);
    expect(ids(input(seats, [lrm, ac2, ac5]))).toEqual([
      'lower',
      'lower',
      'upper',
    ]);
    expect(ids(input([...seats, socket('spare', 0.35, 3, 50)]))).toEqual([
      'upper',
      'lower',
    ]);
  });

  it('respects a dedicated rack even when the spare bore is larger', () => {
    const dedicated = {
      ...small,
      barrelFit: undefined,
      podFace: { width: 4, height: 3, front: 1 },
    };
    const result = assembleCustomMount(input([large, dedicated]));
    expect(result.placements.map((p) => p.hardpointId)).toEqual([
      'upper',
      'lower',
    ]);
  });

  it('leaves estimated, multi-port, authored, differently segmented or physically ambiguous pairs alone', () => {
    const fit = { width: 3.91, height: 3.91, front: 5 };
    for (const change of [
      { barrelFit: { ...fit, estimated: true as const } },
      { barrelFit: { ...fit, sleeveWells: 2 } },
      { allowed: ['gun'] },
      { section: S.LEFT_FOREARM },
      { barrelFit: { ...fit, height: 10 } },
      { barrelFit: { ...fit, width: 10 } },
    ]) {
      const result = assembleCustomMount(
        input([large, { ...small, ...change }]),
      );
      expect(result.placements.map((p) => p.hardpointId)).toEqual([
        'upper',
        'lower',
      ]);
    }
  });
});
