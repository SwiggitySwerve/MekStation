/**
 * Interactive Session — resolver-input collaborator.
 *
 * Extracted from `InteractiveSession` so the class stays a thin
 * state-machine coordinator. This module owns the small, pure helpers
 * that shape the inputs the gameplay resolvers consume: the injected
 * roller adapter and the per-unit physical-attack context.
 *
 * Every helper is a pure function of its arguments — no class state is
 * touched. Behaviour is preserved exactly.
 */

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IHexGrid } from '@/types/gameplay/HexGridInterfaces';
import type { IPhysicalAttackContext } from '@/utils/gameplay/gameSession';
import type { IWeaponLocationSource } from '@/utils/gameplay/gameSessionPhysicalWeaponUsage';

import {
  diceRollerFromD6,
  type D6Roller,
  type DiceRoller,
} from '@/utils/gameplay/diceTypes';

import { buildEnginePhysicalContext } from './InteractiveSession.physicalAttackContext';

/**
 * Adapter that lifts the injected `D6Roller` into a `DiceRoller` (a
 * full 2d6 result). Resolvers like `resolveAllAttacks` /
 * `resolveHeatPhase` / `resolveAllPhysicalAttacks` consume `DiceRoller`
 * — this keeps the injection point uniform without refactoring those
 * resolvers' parameter type. Returns `undefined` to fall back to the
 * resolver's default when no roller was injected.
 */
export function diceRollerForResolvers(
  d6Roller: D6Roller | undefined,
): DiceRoller | undefined {
  if (!d6Roller) return undefined;
  return diceRollerFromD6(d6Roller);
}

export class SessionHasNoDiceRollerError extends Error {
  constructor() {
    super(
      'This session has no dice roller, so it cannot resolve a roll. Construct it with a seeded or injected roller.',
    );
    this.name = 'SessionHasNoDiceRollerError';
  }
}

/** Reject both single-die and paired rolls before consuming any draws. */
export const missingDiceRoller = (): never => {
  throw new SessionHasNoDiceRollerError();
};

/**
 * Build the per-unit `IPhysicalAttackContext` map the physical-attack
 * resolver needs (attacker tonnage, piloting skill, hexes moved this
 * turn). Falls back to the defaults (65t / piloting 5) for any
 * unit missing from the cached maps — same defaults the class used.
 */
export function physicalContextByUnit(
  session: IGameSession,
  tonnageByUnit: ReadonlyMap<string, number> | undefined,
  pilotingByUnit: Map<string, number>,
  grid?: IHexGrid,
  weaponsByUnit?: ReadonlyMap<string, readonly IWeaponLocationSource[]>,
): Map<string, IPhysicalAttackContext> {
  const map = new Map<string, IPhysicalAttackContext>();
  for (const [unitId, unit] of Object.entries(session.currentState.units)) {
    map.set(
      unitId,
      buildEnginePhysicalContext({
        unit,
        attackerTonnage: tonnageByUnit?.get(unitId),
        weapons: weaponsByUnit?.get(unitId),
        pilotingSkill: unit.piloting ?? pilotingByUnit.get(unitId),
        grid,
      }),
    );
  }
  return map;
}
