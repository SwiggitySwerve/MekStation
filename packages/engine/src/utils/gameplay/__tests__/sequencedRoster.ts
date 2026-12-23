// @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
import { GameSide, type IGameUnit } from '@/types/gameplay';
export function turnUnit(
  id: string,
  overrides: Partial<IGameUnit> = {},
): IGameUnit {
  return {
    id,
    name: id,
    unitRef: id,
    pilotRef: id,
    side: id[0] === 'p' ? GameSide.Player : GameSide.Opponent,
    gunnery: 4,
    piloting: 5,
    tonnage: 50,
    armorByLocation: {
      head: 9,
      center_torso: 24,
      left_torso: 17,
      right_torso: 17,
      left_arm: 13,
      right_arm: 13,
      left_leg: 19,
      right_leg: 19,
    },
    structureByLocation: {
      head: 3,
      center_torso: 16,
      left_torso: 12,
      right_torso: 12,
      left_arm: 8,
      right_arm: 8,
      left_leg: 12,
      right_leg: 12,
    },
    ...overrides,
  };
}
