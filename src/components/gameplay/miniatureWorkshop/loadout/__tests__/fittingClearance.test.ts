/* @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
import { fittingClearance } from '../surfaces/frame';

function block(x: number, y: number, z = 0): IMechPart {
  return {
    id: 'block',
    group: MechPartGroup.Upper,
    material: MechPartMaterial.Armor,
    center: [x, y, z],
    size: [2, 2, 2],
    bevel: 0,
  };
}

it.each([1, -1] as const)(
  'clears an offset flange and adjoining baffle, stopping before a remote limb in direction %s',
  (dir) => {
    // The join is clear. Only the flange touches the baffles at its side.
    const fitting = [block(0, dir), block(2, dir)];
    const body = [
      block(3, dir * 8),
      block(3, dir * 2.5, 1),
      block(3, dir * 0.5, 1),
      block(0, -dir),
    ];
    expect(fittingClearance(fitting, body, dir)).toBeCloseTo(3.5);
    expect(fittingClearance(fitting, body.reverse(), dir)).toBeCloseTo(3.5);
  },
);

it('leaves a recessed fitting alone when the surrounding blocks only meet at faces', () => {
  expect(
    fittingClearance(
      [block(0, 1)],
      [block(0, -1), block(0, 3), block(2, 1), block(0, 1, 2)],
      1,
    ),
  ).toBe(0);
});
