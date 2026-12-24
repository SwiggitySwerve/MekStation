/**
 * The short name printed on a map counter, in a live battle and in a replay.
 * Infantry and battle armor names carry their weapon and squad size in
 * brackets; the short name must not cut into one.
 */
import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  Facing,
  GameEventType,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { deriveHexMapStateFromEvents } from '../useHexMapStateFromEvents';
import { makeEvent, makeUnit } from './useHexMapStateFromEvents.test-helpers';

function liveDesignation(name: string, unitType: UnitType): string {
  const state: IUnitGameState = {
    id: 'u1',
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
    lockState: LockState.Pending,
  };
  return unitStateToToken('u1', state, {
    name,
    side: GameSide.Player,
    unitType,
  }).designation;
}

function replayDesignation(name: string, unitType: UnitType): string {
  const unit: Partial<IGameUnit> = { unitType };
  const created = makeEvent({
    sequence: 0,
    type: GameEventType.GameCreated,
    payload: {
      config: {
        mapRadius: 5,
        turnLimit: 0,
        victoryConditions: ['destruction'],
        optionalRules: [],
      },
      units: [makeUnit({ id: 'u1', name, side: GameSide.Player, ...unit })],
    },
  });
  return deriveHexMapStateFromEvents([created], 0).tokens[0].designation;
}

it.each([
  ['Foot Platoon (Rifle)', UnitType.INFANTRY, 'FP'],
  ['Foot Platoon (Rifle) 1', UnitType.INFANTRY, 'FP1'],
  ['Jump Platoon (CCAF) (SRM 3045+)', UnitType.INFANTRY, 'JP'],
  ['Elemental Battle Armor [Laser](Sqd5)', UnitType.BATTLE_ARMOR, 'EBA'],
  ['IS Standard Battle Armor [Laser](Sqd4)', UnitType.BATTLE_ARMOR, 'ISBA'],
  // Other unit types keep every word.
  ['Atlas AS7-D', UnitType.BATTLEMECH, 'AAD'],
  ['Schrek PPC Carrier (Armor)', UnitType.VEHICLE, 'SPC('],
])('%s (%s) reads %s on the map', (name, unitType, expected) => {
  expect(liveDesignation(name, unitType)).toBe(expected);
  expect(replayDesignation(name, unitType)).toBe(expected);
});
