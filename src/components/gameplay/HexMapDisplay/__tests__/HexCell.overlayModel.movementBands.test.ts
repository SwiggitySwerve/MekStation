// @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
import { HEX_COLORS } from '@/constants/hexMap';
import { MAP_FILL_STRENGTHS } from '@/constants/mapOverlays';
import { MovementType, type IMovementRangeHex } from '@/types/gameplay';

import { deriveHexOverlayState } from '../HexCell.overlayModel';

const base = {
  isHovered: false,
  isInAttackRange: false,
  isInPath: false,
  isSelected: false,
};
const hex = (
  movementType: MovementType,
  reachable: boolean,
  options: IMovementRangeHex['movementModeOptions'] = undefined,
): IMovementRangeHex => ({
  hex: { q: 1, r: 0 },
  mpCost: 2,
  movementType,
  reachable,
  movementModeOptions: options,
});

describe('movement band fills', () => {
  it('tints walk and run as two shades of one hue', () => {
    expect(HEX_COLORS.movementRangeWalk).toBe('#67e8f9');
    expect(HEX_COLORS.movementRangeRun).toBe('#0891b2');
  });

  it('fills a walkable hex the run overlay lists as Run with the walk tint, once', () => {
    const state = deriveHexOverlayState({
      ...base,
      movementInfo: hex(MovementType.Run, true, [
        { movementType: MovementType.Run, reachable: true, mpCost: 2 },
        { movementType: MovementType.Walk, reachable: true, mpCost: 2 },
      ]),
    });
    expect(state).toMatchObject({
      fill: HEX_COLORS.movementRangeWalk,
      kind: 'movement-legal',
      opacity: MAP_FILL_STRENGTHS.standard.movement,
    });
    expect(state.movementNonColorEncoding).toBeUndefined();
  });

  it('treats a hex reachable only by an overlapping option as legal in that band', () => {
    const state = deriveHexOverlayState({
      ...base,
      movementInfo: hex(MovementType.Walk, false, [
        { movementType: MovementType.Walk, reachable: false, mpCost: 9 },
        { movementType: MovementType.Run, reachable: true, mpCost: 5 },
      ]),
    });
    expect(state).toMatchObject({
      fill: HEX_COLORS.movementRangeRun,
      kind: 'movement-legal',
      movementNonColorEncoding: 'run-dashed-border',
    });
  });

  it('keeps blocked and jump cues', () => {
    expect(
      deriveHexOverlayState({
        ...base,
        movementInfo: hex(MovementType.Run, false),
      }),
    ).toMatchObject({
      fill: HEX_COLORS.movementRangeUnreachable,
      kind: 'movement-blocked',
      movementNonColorEncoding: 'blocked-cross-hatch',
    });
    expect(
      deriveHexOverlayState({
        ...base,
        movementInfo: hex(MovementType.Jump, true),
      }).fill,
    ).toBe(HEX_COLORS.movementRangeJump);
  });
});
