import {
  Facing,
  type GameSide,
  type IComponentDamageState,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';

import type { IPhysicalAttackInput } from '../physicalAttacks';

import { placeUnit, setTerrain } from '../hexGrid';
import { makeComponentDamage } from '../movement/__tests__/reachable.test-helpers';
import { idleUnitFields } from './idleUnitFields.test-helpers';

export const DEFAULT_COMPONENT_DAMAGE: IComponentDamageState =
  makeComponentDamage();

export function makeInput(
  overrides: Partial<IPhysicalAttackInput> = {},
): IPhysicalAttackInput {
  return {
    attackerTonnage: 80,
    pilotingSkill: 5,
    componentDamage: DEFAULT_COMPONENT_DAMAGE,
    attackType: 'punch',
    ...overrides,
  };
}

export function makePhysicalProjectionUnit(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side,
    position,
    ...idleUnitFields(),
    facing: Facing.South,
    componentDamage: DEFAULT_COMPONENT_DAMAGE,
    prone: false,
    ...overrides,
  };
}

export function makeDiceSequence(values: number[]) {
  let i = 0;
  return () => {
    if (i >= values.length) return values[values.length - 1];
    return values[i++];
  };
}

/** A radius-two grid with only the listed hexes; an unlisted one is off the map. */
function makeSparseGrid(
  cells: readonly (readonly [number, number, string, number, string?])[],
): IHexGrid {
  return {
    config: { radius: 2 },
    hexes: new Map(
      cells.map(([q, r, terrain, elevation, occupantId = null]) => [
        `${q},${r}`,
        { coord: { q, r }, occupantId, terrain, elevation },
      ]),
    ),
  };
}

export function makeDisplacementGrid(): IHexGrid {
  return makeSparseGrid([
    [0, 0, 'clear', 0, 'attacker'],
    [1, 0, 'clear', 0, 'target'],
    [1, 1, 'clear', 0],
    [2, 0, 'clear', 2],
    [0, 1, 'clear', 1],
  ]);
}

export function makeBreakGrappleGrid(): IHexGrid {
  return makeSparseGrid([
    [0, 0, 'clear', 0, 'attacker'],
    [0, -1, 'clear', 0],
    [1, -1, 'water:2', 0],
    [1, 0, 'magma', 0],
    [0, 1, 'clear', -2],
    [-1, 1, 'water:1', -2],
    [-1, 0, 'clear', 0],
  ]);
}

export function makeDropShipRadiusDisplacementGrid(
  primaryRadiusTwoTerrain = 'clear',
): IHexGrid {
  const hexes = new Map();
  const coords = [
    { q: 0, r: 0 },
    { q: 0, r: 1 },
    { q: 0, r: 2 },
    { q: -1, r: 2 },
    { q: -2, r: 2 },
    { q: -2, r: 1 },
    { q: 2, r: 0 },
    { q: 1, r: 1 },
    { q: -2, r: 0 },
    { q: -1, r: -1 },
    { q: 2, r: -2 },
    { q: 2, r: -1 },
    { q: 0, r: -2 },
    { q: 1, r: -2 },
  ];

  for (const coord of coords) {
    const key = `${coord.q},${coord.r}`;
    hexes.set(key, {
      coord,
      occupantId: coord.q === 0 && coord.r === 0 ? 'target' : null,
      terrain: key === '0,2' ? primaryRadiusTwoTerrain : 'clear',
      elevation: 0,
    });
  }

  return { config: { radius: 2 }, hexes };
}

export function makeBlockedDfaDisplacementGrid(): IHexGrid {
  return [
    { q: 1, r: 1 },
    { q: 2, r: 0 },
    { q: 0, r: 1 },
  ].reduce(
    (grid, coord) => placeUnit(grid, coord, `blocker-${coord.q},${coord.r}`),
    makeDisplacementGrid(),
  );
}

export function makeBlockedChargeDisplacementGrid(): IHexGrid {
  return placeUnit(makeDisplacementGrid(), { q: 1, r: 1 }, 'charge-blocker');
}

/** `blockerId` stands at 1,1, with an empty hex at 1,2 beyond it. */
function makeOccupiedDestinationGrid(blockerId: string): IHexGrid {
  const grid = placeUnit(makeDisplacementGrid(), { q: 1, r: 1 }, blockerId);
  return {
    ...grid,
    hexes: new Map(grid.hexes).set('1,2', {
      coord: { q: 1, r: 2 },
      occupantId: null,
      terrain: 'clear',
      elevation: 0,
    }),
  };
}

export function makeDominoDisplacementGrid(): IHexGrid {
  return makeOccupiedDestinationGrid('domino-blocker');
}

export function makeFriendlyPreferredDisplacementGrid(): IHexGrid {
  const grid = makeOccupiedDestinationGrid('target-friend');
  const hexes = new Map(grid.hexes);
  const alternateDestination = hexes.get('0,1');
  if (!alternateDestination) throw new Error('Hex at 0,1 does not exist');
  hexes.set('0,1', { ...alternateDestination, elevation: 0 });
  return { ...grid, hexes };
}

export function makeProhibitedChargeDisplacementGrid(
  terrain: string = 'impassable',
): IHexGrid {
  return setTerrain(makeDisplacementGrid(), { q: 1, r: 1 }, terrain);
}

export function terrainFeature(type: string, level: number): string {
  return JSON.stringify([{ type, level }]);
}

export { ActuatorType } from '@/types/construction/MechConfigurationSystem';
export {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
export type { IComponentDamageState } from '@/types/gameplay';
export { UnitType } from '@/types/unit/BattleMechInterfaces';
export {
  calculatePunchDamage,
  calculateHandWeaponDamage,
  calculateKickDamage,
  calculateChargeDamageToTarget,
  calculateChargeDamageToAttacker,
  calculateDFADamageToTarget,
  calculateDFADamageToAttacker,
  calculateThrashDamage,
  calculateBrushOffDamage,
  calculatePunchToHit,
  calculateKickToHit,
  calculateChargeToHit,
  calculateDFAToHit,
  calculatePushToHit,
  calculateTripToHit,
  calculateThrashToHit,
  calculateGrappleToHit,
  calculateBreakGrappleToHit,
  calculateMeleeWeaponToHit,
  calculatePhysicalToHit,
  calculatePhysicalDamage,
  getPhysicalMissConsequences,
  canPunch,
  canKick,
  canCharge,
  canDFA,
  canMeleeWeapon,
  canPush,
  canBrushOffPhysical,
  canTripPhysical,
  canThrashPhysical,
  canGrapplePhysical,
  canBreakGrapplePhysical,
  canJumpJetAttackPhysical,
  canThrash,
  canTrip,
  computeDisplacementWithDominoChain,
  computeChargeDisplacementOutcome,
  computeBreakGrappleDisplacementOutcome,
  computeDfaDisplacementOutcome,
  computePreferredDisplacement,
  computeValidDisplacement,
  BATTLEMECH_MAX_DISPLACEMENT_ELEVATION_CHANGE,
  isTargetDirectlyAhead,
  applyUnderwaterModifier,
  determinePhysicalHitLocation,
  resolvePhysicalAttack,
  chooseBestPhysicalAttack,
  PUNCH_HIT_TABLE,
  KICK_HIT_TABLE,
  TSM_ACTIVATION_HEAT,
  sourceContainsGroundedDropShip,
  canBreakGrapple,
  canBrushOff,
  canGrapple,
  getBreakGrappleAttackToHitModifiers,
  getBreakGrappleWeightClassModifier,
  getBrushOffAttackToHitModifiers,
  getGrappleAttackToHitModifiers,
  canJumpJetAttack,
  getJumpJetAttackDamage,
  getJumpJetAttackToHitModifiers,
  getThrashAttackDamageForWeight,
  getTripAttackBaseToHitAdjustment,
  getEligiblePhysicalAttacks,
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
} from '../physicalAttacks';
export type { IPhysicalAttackInput } from '../physicalAttacks';
