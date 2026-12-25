/**
 * Falls that happen at once, with no piloting check: a missed death from
 * above, a unit shoved off a ledge, and one on ice that breaks.
 */
import {
  type IFallOnUnit,
  type IGameSession,
  type IHexGrid,
  type IPendingPSR,
  type IPhysicalDisplacement,
  type IUnitGameState,
  PSRTrigger,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { skillsInBattle } from './crewSeats';
import { fallOnUnitEvents } from './fallOnUnit';
import { appendEvent } from './gameSessionCore';
import { fallDropBetween, shoveDrop } from './movement/fallDrop';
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
 *
 * On another unit it lands on its back; if it misses that unit it falls beside
 * it, however little lower that is (TWGameManager.java:9612-9645).
 */
export function shovedUnitFall(
  fallen: IFallenUnit,
  displacement: IPhysicalDisplacement,
  attackerId: string,
  grid: IHexGrid,
  onUnit?: IFallOnUnit,
): PhysicalFall | undefined {
  const { from, reason, to, unitId } = displacement;
  const missed = onUnit?.hit === false;
  const drop = missed
    ? (fallDropBetween(grid, from, to) ?? { height: 0 })
    : shoveDrop(displacement, attackerId, grid);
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
    { drop, fallRoll: onUnit?.hit ? DFA_MISS_FALL_ROLL : undefined },
  );
}

/** A 'Mech goes down with the ice it stands on (TWGameManager.java:31488). */
export function iceFall(fallen: IFallenUnit, waterDepth: number): PhysicalFall {
  return immediateFall(
    fallen,
    {
      entityId: fallen.unit.id,
      reason: 'The ice broke',
      additionalModifier: 0,
      triggerSource: 'ice_broken',
    },
    { drop: { height: waterDepth, waterDepth } },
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
    pilotingTarget: pilotingTargetFor(
      unit,
      piloting,
      psr,
      optionalRules,
      // Falls nobody rolled for (TWGameManager.java:9741, 17060, 17265).
      null,
    ),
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
    readonly fallsOnUnits: readonly IFallOnUnit[];
    readonly d6Roller: D6Roller;
    readonly grid?: IHexGrid;
  },
): IGameSession {
  const { attackerId, d6Roller, displacements, fallsOnUnits, grid } = options;
  if (!grid) return session;
  return displacements.reduce((shoved, displacement) => {
    const onUnit = fallsOnUnits.find(
      ({ unitId }) => unitId === displacement.unitId,
    );
    const current = onUnit
      ? fallOnUnitEvents(shoved, onUnit, { d6Roller, grid }).reduce(
          appendEvent,
          shoved,
        )
      : shoved;
    const unit = current.currentState.units[displacement.unitId];
    const piloting = skillsInBattle(current, displacement.unitId).piloting;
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
      onUnit,
    );
    return fall ? appendUnitFall(current, { ...fall, grid }) : current;
  }, session);
}
