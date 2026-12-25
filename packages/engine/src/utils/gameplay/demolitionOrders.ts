/**
 * What a charge can be laid on and who may be ordered to. Pages ask this for
 * their buttons, so it stays free of the explosion (`demolitionCharges.ts`).
 */
import type {
  IDemolitionCharge,
  IGameSession,
  IUnitGameState,
  StructureKind,
} from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';

import type { IOrderLog } from './orderLog';

import { swarmHostId } from './battlearmor/swarm';
import { airborneTerrainFeaturesFromSession } from './combatAirborneTerrain';
import { isStandingBridge, isStandingFuelTank } from './damageableCover';
import {
  carriesCharges,
  chargeDamage,
  type DemolitionOrder,
} from './demolitionState';
import { isTargetableBuilding } from './hexTarget';

/** What stands in the hex that a charge can damage. */
export function structureIn(
  log: Pick<IGameSession, 'events' | 'currentState'>,
  hex: IDemolitionCharge['hex'],
): 'building' | StructureKind | undefined {
  const features = airborneTerrainFeaturesFromSession(log, hex);
  if (features.some(isTargetableBuilding)) return 'building';
  if (features.some(isStandingBridge)) return 'bridge';
  return features.some(isStandingFuelTank) ? 'fuel-tank' : undefined;
}

/** Whether the unit may be given the order in its weapon phase turn. */
export function mayOrderDemolition(
  log: IOrderLog,
  unit: IUnitGameState,
  order: DemolitionOrder,
): boolean {
  if (log.currentState.phase !== GamePhase.WeaponAttack) return false;
  switch (order) {
    case 'lay-charges':
      return (
        !unit.layingCharges &&
        carriesCharges(unit) &&
        swarmHostId(unit) === undefined &&
        structureIn(log, unit.position) !== undefined
      );
    case 'set-charges':
      // Also when the building fell meanwhile, so the troopers are free again.
      return chargeDamage(unit) > 0;
    case 'detonate-charges':
      return (log.currentState.demolitionCharges ?? []).some(
        (charge) =>
          charge.side === unit.side &&
          !charge.setOffBy &&
          structureIn(log, charge.hex) !== undefined,
      );
  }
}
