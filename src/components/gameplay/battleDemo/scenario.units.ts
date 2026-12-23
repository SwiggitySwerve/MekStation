import type { IMovementStackingUnit } from '@/utils/gameplay/movement/stacking';

/**
 * Mutable per-unit ledger state and its projection into immutable demo frames
 * (map token, armor pips and aggregate condition figures).
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import {
  LockState,
  MovementType,
  TokenUnitType,
  type ArmorPipState,
  type Facing,
  type IHexCoordinate,
  type IMechToken,
  type PipLocationState,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { angleToFacing, hexAngle } from '@/utils/gameplay/hexMath';

import type { IDemoUnit } from './types';

import {
  DEMO_LOCATIONS,
  type DemoLocation,
  type IDemoProfile,
} from './scenario.cast';

export interface IDemoUnitState {
  readonly profile: IDemoProfile;
  position: IHexCoordinate;
  facing: Facing;
  armor: Record<DemoLocation, number>;
  structure: Record<DemoLocation, number>;
  heat: number;
  pendingHeat: number;
  destroyed: boolean;
}

export function facingToward(from: IHexCoordinate, to: IHexCoordinate): Facing {
  return angleToFacing(hexAngle(from, to));
}

function total(values: Readonly<Record<DemoLocation, number>>): number {
  return DEMO_LOCATIONS.reduce((acc, location) => acc + values[location], 0);
}

function pip(unit: IDemoUnitState, location: DemoLocation): PipLocationState {
  const { armor, structure } = unit;
  if (armor[location] >= unit.profile.armor[location]) return 'full';
  if (armor[location] > 0) return 'partial';
  return structure[location] > 0 ? 'structure' : 'destroyed';
}

/** Quads carry their front legs in the arm locations. */
function pipState(unit: IDemoUnitState): ArmorPipState {
  const at = (location: DemoLocation) => pip(unit, location);
  if (unit.profile.archetype === 'quad') {
    return {
      archetype: 'quad',
      locations: {
        head: at('head'),
        centerTorso: at('center_torso'),
        frontLeftLeg: at('left_arm'),
        frontRightLeg: at('right_arm'),
        rearLeftLeg: at('left_leg'),
        rearRightLeg: at('right_leg'),
      },
    };
  }
  return {
    archetype: unit.profile.archetype,
    locations: {
      head: at('head'),
      centerTorso: at('center_torso'),
      leftTorso: at('left_torso'),
      rightTorso: at('right_torso'),
      leftArm: at('left_arm'),
      rightArm: at('right_arm'),
      leftLeg: at('left_leg'),
      rightLeg: at('right_leg'),
    },
  };
}

export function initialUnitState(
  profile: IDemoProfile,
  facing: Facing,
): IDemoUnitState {
  return {
    profile,
    position: profile.start,
    facing,
    armor: { ...profile.armor },
    structure: { ...profile.structure },
    heat: 0,
    pendingHeat: 0,
    destroyed: false,
  };
}

/** The smallest live unit state the shared stacking owner reads. Demo units
 * are always grounded mechs, and a LAM stays in mech mode. */
export function stackingOccupant(unit: IDemoUnitState): IMovementStackingUnit {
  const { profile } = unit;
  return {
    unit: {
      id: profile.id,
      side: profile.side,
      unitType:
        profile.archetype === 'lam' ? 'LandAirMek' : UnitType.BATTLEMECH,
      position: unit.position,
      facing: unit.facing,
      heat: unit.heat,
      movementThisTurn: MovementType.Stationary,
      hexesMovedThisTurn: 0,
      armor: {},
      structure: {},
      destroyedLocations: [],
      destroyedEquipment: [],
      ammo: {},
      pilotWounds: 0,
      pilotConscious: true,
      destroyed: unit.destroyed,
      lockState: LockState.Pending,
    },
  };
}

export function toDemoUnit(unit: IDemoUnitState): IDemoUnit {
  const { profile } = unit;
  const token: IMechToken = {
    unitId: profile.id,
    name: profile.callsign,
    designation: profile.designation,
    side: profile.side,
    position: { ...unit.position },
    facing: unit.facing,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: unit.destroyed,
    unitType: TokenUnitType.Mech,
    weightClass: profile.weightClass,
    chassisArchetype: profile.archetype,
    isQuad: profile.archetype === 'quad',
    isLAM: profile.archetype === 'lam',
    armorPipState: pipState(unit),
  };
  return {
    token,
    armor: total(unit.armor),
    maxArmor: total(profile.armor),
    structure: total(unit.structure),
    maxStructure: total(profile.structure),
    heat: unit.heat,
    loadout: [...profile.weapons, ...(profile.jumpJets ? ['Jump Jets'] : [])],
  };
}
