import type {
  IHex,
  IHexGrid,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';

import {
  Facing,
  FiringArc,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';

export function makeGrid(): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -4; q <= 4; q++) {
    for (let r = -4; r <= 4; r++) {
      hexes.set(`${q},${r}`, {
        coord: { q, r },
        occupantId: null,
        terrain: 'clear',
        elevation: 0,
      });
    }
  }
  return { config: { radius: 4 }, hexes };
}

export function makeUnitState(
  id: string,
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    prone: false,
    gunnery: 4,
    lockState: LockState.Planning,
    ...overrides,
  };
}

export function makeWeapon(
  id: string,
  location: string,
  overrides: Partial<IWeaponStatus> = {},
): IWeaponStatus {
  return {
    id,
    name: id,
    location,
    mountingArc: FiringArc.Front,
    destroyed: false,
    firedThisTurn: false,
    heat: 3,
    damage: 5,
    ranges: { short: 3, medium: 6, long: 9 },
    ...overrides,
  };
}

// The twisted-Mech weapon loadout, one weapon per mount location.
// Geometry from (0,0) with leg facing North (0°) and torso secondaryFacing Northeast (60°):
// - (2,-1) is 90°: Right relative to legs (North), Front relative to torso (Northeast).
// - (-2,0) is 300°: Front relative to legs (North), Left relative to torso (Northeast).
// - (0,2) is 180°: Rear relative to legs (North), Right relative to torso (Northeast).
// - (-2,2) is 240°: Left relative to legs (North), Rear relative to torso (Northeast).
// - (1,1) is 150°: Rear relative to legs (North), Right relative to torso (Northeast),
//   but WOULD be Front if a +1 twist were erroneously applied twice (to Southeast 120°).
export const torsoFront = makeWeapon('ct-ml', 'center_torso', {
  mountingArc: FiringArc.Front,
});
export const torsoRear = makeWeapon('ct-rear-ml', 'center_torso', {
  mountingArc: FiringArc.Rear,
});
export const rightArm = makeWeapon('ra-ml', 'right_arm', {
  mountingArc: undefined,
  mountingArcs: [FiringArc.Front, FiringArc.Right],
});
export const leftArm = makeWeapon('la-ml', 'left_arm', {
  mountingArc: undefined,
  mountingArcs: [FiringArc.Front, FiringArc.Left],
});
export const leftLeg = makeWeapon('ll-ml', 'left_leg', {
  mountingArc: FiringArc.Front,
});
export const rightLeg = makeWeapon('rl-ml', 'RL', {
  mountingArc: FiringArc.Front,
});
