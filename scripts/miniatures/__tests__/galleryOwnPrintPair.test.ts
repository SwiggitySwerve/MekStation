/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IHeldTool, IHeldToolInput } from '../gallery/heldTool';

import { pairedOwnPrint } from '../gallery/toolGrip';

/** A print 50 tall, so two grips may differ by less than 0.25. */
const surfaces = [
  {
    group: MechPartGroup.Upper,
    material: MechPartMaterial.Armor,
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 50]),
    normals: new Float32Array(9),
    indices: new Uint32Array([0, 1, 2]),
  },
];
const print = (designId: string) =>
  ({
    asset: { id: 'print', designId },
    studio: surfaces,
    board: surfaces,
  }) as unknown as IHeldToolInput;

const extractor = (boardOffset = 0, missing?: MountLevel) =>
  jest.fn((_: IHeldToolInput, level: MountLevel, instanceId: string) =>
    level === missing
      ? undefined
      : ({
          level,
          instanceId,
          modelId: 'print',
          sourceHash: 'source',
          equipmentId: 'mace',
          location: L.RIGHT_ARM,
          owner: S.RIGHT_HAND,
          grip: {
            ...IDENTITY_FRAME,
            origin: [level === MountLevel.Board ? boardOffset : 0, 0, 0],
          },
        } as unknown as IHeldTool),
  );

it('reads studio then board from the design’s own print and pairs them', () => {
  const input = print('print');
  const extract = extractor(0.2);
  const pair = pairedOwnPrint(input, 'mount', extract)!;
  expect(extract.mock.calls).toEqual([
    [input, MountLevel.Studio, 'mount'],
    [input, MountLevel.Board, 'mount'],
  ]);
  expect([pair.studio.level, pair.board.level]).toEqual([
    MountLevel.Studio,
    MountLevel.Board,
  ]);
});

it('reads nothing from another design’s print', () => {
  const extract = extractor();
  expect(pairedOwnPrint(print('other'), 'mount', extract)).toBeUndefined();
  expect(extract).not.toHaveBeenCalled();
});

it('does not read the board level when the studio level gives no tool', () => {
  const extract = extractor(0, MountLevel.Studio);
  expect(pairedOwnPrint(print('print'), 'mount', extract)).toBeUndefined();
  expect(extract).toHaveBeenCalledTimes(1);
});

it('rejects grips that disagree at the studio print’s scale', () => {
  expect(
    pairedOwnPrint(print('print'), 'mount', extractor(0.3)),
  ).toBeUndefined();
});
