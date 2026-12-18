/**
 * The single owner of the hosted move order's offered modes and the
 * planner's Jump-to-Walk fallback.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 */
import { MovementType, type IMovementCapability } from '@/types/gameplay';

import {
  isJumpRefused,
  offeredMovementModes,
  offeredMovementType,
} from '../NetworkedGameSurface.moveModes';

const NO_JETS: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };
const JETS: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 4 };

describe('offeredMovementModes', () => {
  it('offers Walk and Run only for a known jetless capability', () => {
    expect(offeredMovementModes(NO_JETS)).toEqual([
      MovementType.Walk,
      MovementType.Run,
    ]);
  });

  it('offers Jump for a known capability with jump MP', () => {
    expect(offeredMovementModes(JETS)).toEqual([
      MovementType.Walk,
      MovementType.Run,
      MovementType.Jump,
    ]);
  });

  it('offers every mode when the capability is unknown', () => {
    expect(offeredMovementModes(undefined)).toContain(MovementType.Jump);
  });
});

describe('offeredMovementType', () => {
  it('returns a drafted Jump to Walk for a known jetless capability', () => {
    expect(isJumpRefused(MovementType.Jump, NO_JETS)).toBe(true);
    expect(offeredMovementType(MovementType.Jump, NO_JETS)).toBe(
      MovementType.Walk,
    );
  });

  it('keeps a drafted Jump with jets or an unknown capability', () => {
    expect(offeredMovementType(MovementType.Jump, JETS)).toBe(
      MovementType.Jump,
    );
    expect(offeredMovementType(MovementType.Jump, undefined)).toBe(
      MovementType.Jump,
    );
  });

  it('keeps ground modes whatever the capability', () => {
    expect(isJumpRefused(MovementType.Run, NO_JETS)).toBe(false);
    expect(offeredMovementType(MovementType.Run, NO_JETS)).toBe(
      MovementType.Run,
    );
  });
});
