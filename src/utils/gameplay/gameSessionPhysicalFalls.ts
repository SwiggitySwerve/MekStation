/**
 * Falls that a physical attack causes at once, with no piloting check: a
 * missed death from above, and a unit shoved off a ledge.
 */
import {
  type IGameSession,
  type IHexGrid,
  type IPendingPSR,
  type IPhysicalDisplacement,
  type IUnitGameState,
  PSRTrigger,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { displacementFallDrop } from './movement/fallDrop';
import {
  DFA_MISS_FALL_HEIGHT,
  DFA_MISS_FALL_ROLL,
} from './physicalAttacks/constants';
import { appendUnitFall, type IUnitFall, pilotingTargetFor } from './unitFall';

type PhysicalFall = Omit<IUnitFall, 'grid'>;

interface IFallenUnit {
  readonly unit: IUnitGameState;
  readonly piloting: number;
  readonly optionalRules?: readonly string[];
  readonly d6Roller: D6Roller;
}

/**
 * A missed death from above drops the attacker two levels onto its back. The
 * pilot rolls against the unit's ordinary piloting target, damage included
 * (MegaMek 48fcb2f64 TWGameManager.java:17060, 17265).
 */
export function dfaMissFall(fallen: IFallenUnit): PhysicalFall {
  return immediateFall(
    fallen,
    {
      entityId: fallen.unit.id,
      reason: 'Missed DFA',
      additionalModifier: 0,
      triggerSource: 'dfa_miss',
      reasonCode: PSRTrigger.DFAMiss,
    },
    {
      drop: { height: DFA_MISS_FALL_HEIGHT },
      fallRoll: DFA_MISS_FALL_ROLL,
      location: 'dfa_miss',
    },
  );
}

/**
 * A unit shoved down two or more levels falls at once
 * (MegaMek 48fcb2f64 TWGameManager.java:9737-9750). It lands under the check
 * the shove queued, which the fall then clears. An attacker who steps into
 * the hex it just emptied keeps its footing; one that overshoots a missed
 * charge does not.
 */
export function shovedUnitFall(
  fallen: IFallenUnit,
  displacement: IPhysicalDisplacement,
  attackerId: string,
  grid: IHexGrid,
): PhysicalFall | undefined {
  const { from, reason, to, unitId } = displacement;
  const shoved = unitId !== attackerId || reason === 'charge_miss';
  if (!shoved || reason === 'break-grapple' || reason === 'domino_step_out')
    return undefined;
  const drop = displacementFallDrop(grid, from, to);
  if (!drop || fallen.unit.destroyed) return undefined;
  const queued = fallen.unit.pendingPSRs ?? [];
  return immediateFall(
    fallen,
    queued[queued.length - 1] ?? {
      entityId: unitId,
      reason: 'Shoved off a ledge',
      additionalModifier: 0,
      triggerSource: reason,
    },
    { drop },
  );
}

function immediateFall(
  { d6Roller, optionalRules, piloting, unit }: IFallenUnit,
  psr: IPendingPSR,
  details: Pick<PhysicalFall, 'drop' | 'fallRoll' | 'location'>,
): PhysicalFall {
  return {
    ...details,
    unitId: unit.id,
    pilotingTarget: pilotingTargetFor(unit, piloting, psr, optionalRules),
    d6Roller,
    reason: psr.reason,
    reasonCode: psr.reasonCode,
  };
}

export function appendDfaMissFallDamage(
  session: IGameSession,
  options: {
    readonly attackerId: string;
    readonly attackerTonnage: number;
    readonly attackerPilotingSkill: number;
    readonly d6Roller: D6Roller;
    readonly grid?: IHexGrid;
  },
): IGameSession {
  const unit = session.currentState.units[options.attackerId];
  if (!unit) return session;
  return appendUnitFall(session, {
    ...dfaMissFall({
      unit,
      piloting: options.attackerPilotingSkill,
      optionalRules: session.config.optionalRules,
      d6Roller: options.d6Roller,
    }),
    tonnage: options.attackerTonnage,
    grid: options.grid,
  });
}

export function appendShovedUnitFalls(
  session: IGameSession,
  options: {
    readonly attackerId: string;
    readonly displacements: readonly IPhysicalDisplacement[];
    readonly d6Roller: D6Roller;
    readonly grid?: IHexGrid;
  },
): IGameSession {
  const { attackerId, d6Roller, displacements, grid } = options;
  if (!grid) return session;
  return displacements.reduce((current, displacement) => {
    const unit = current.currentState.units[displacement.unitId];
    const piloting = current.units.find(
      (entry) => entry.id === displacement.unitId,
    )?.piloting;
    if (!unit || piloting === undefined) return current;
    const fall = shovedUnitFall(
      {
        unit,
        piloting,
        optionalRules: current.config.optionalRules,
        d6Roller,
      },
      displacement,
      attackerId,
      grid,
    );
    return fall ? appendUnitFall(current, { ...fall, grid }) : current;
  }, session);
}
