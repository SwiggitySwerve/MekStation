import { HEX_COLORS } from '@/constants/hexMap';
import { MAP_FILL_STRENGTHS, MAP_HEX_PAINT } from '@/constants/mapOverlays';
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

const fillOf = ({ paint }: ReturnType<typeof deriveHexOverlayState>) =>
  paint && MAP_HEX_PAINT[paint].fill;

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
    expect(fillOf(state)).toBe(HEX_COLORS.movementRangeWalk);
    expect(state).toMatchObject({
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
    expect(fillOf(state)).toBe(HEX_COLORS.movementRangeRun);
    expect(state).toMatchObject({
      kind: 'movement-legal',
      movementNonColorEncoding: 'run-dashed-border',
    });
  });

  it('keeps blocked and jump cues', () => {
    const blocked = deriveHexOverlayState({
      ...base,
      movementInfo: hex(MovementType.Run, false),
    });
    expect(fillOf(blocked)).toBe(HEX_COLORS.movementRangeUnreachable);
    expect(blocked).toMatchObject({
      kind: 'movement-blocked',
      movementNonColorEncoding: 'blocked-cross-hatch',
    });
    expect(
      fillOf(
        deriveHexOverlayState({
          ...base,
          movementInfo: hex(MovementType.Jump, true),
        }),
      ),
    ).toBe(HEX_COLORS.movementRangeJump);
  });
});
