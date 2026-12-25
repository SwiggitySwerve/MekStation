/**
 * Edge Trigger System — Pilot Edge Point Management
 * Handles Edge point state, usage, and trigger validation.
 */

import type { EdgeTriggerType, IEdgeState } from './types';

export type EdgeBattleMechTriggerType =
  | 'edge_when_headhit'
  | 'edge_when_tac'
  | 'edge_when_ko'
  | 'edge_when_aero_ko'
  | 'edge_when_explosion'
  | 'edge_when_uac_jams_or_malfunctions'
  | 'edge_when_risc_fail'
  | 'edge_when_eject_fails'
  | 'edge_when_breach';

type RepresentedBattleMechEdgeTriggerType =
  | EdgeBattleMechTriggerType
  | 'edge_when_masc_fails';

/** Rerolls of what happens to an aircraft in flight. */
type AircraftEdgeTriggerType =
  | 'edge_when_aero_alt_loss'
  | 'edge_when_aero_explosion'
  | 'edge_when_aero_lucky_crit';

interface IResolveEdgeBattleMechTriggerOptions {
  readonly trigger: EdgeBattleMechTriggerType;
  readonly edgeState: IEdgeState | undefined;
  readonly pilotAbilities: readonly string[];
  readonly shouldTrigger: boolean;
  readonly turn: number;
  readonly unitId: string;
  readonly description: string;
}

type EdgeBattleMechTriggerResolution =
  | {
      readonly used: false;
      readonly trigger: EdgeBattleMechTriggerType;
      readonly edgeState: IEdgeState | undefined;
      readonly reason:
        | 'condition-not-met'
        | 'trigger-not-enabled'
        | 'no-edge-available';
    }
  | {
      readonly used: true;
      readonly trigger: EdgeBattleMechTriggerType;
      readonly edgeState: IEdgeState;
      readonly edgePointsRemaining: number;
    };

/**
 * Edge trigger definitions with descriptions.
 */
export const EDGE_TRIGGERS: Record<
  EdgeTriggerType,
  { name: string; description: string }
> = {
  edge_when_headhit: {
    name: 'Head Hit',
    description: 'Reroll a head-hit location result',
  },
  edge_when_tac: {
    name: 'Through-Armor Critical',
    description: 'Reroll a through-armor critical hit location result',
  },
  edge_when_ko: {
    name: 'Pilot KO',
    description: 'Reroll a pilot knockout consciousness check',
  },
  edge_when_explosion: {
    name: 'Critical Explosion',
    description: 'Reroll a critical hit that would trigger an ammo explosion',
  },
  edge_when_masc_fails: {
    name: 'MASC / Supercharger Failure',
    description: 'Reroll a MASC or supercharger failure check',
  },
  edge_when_uac_jams_or_malfunctions: {
    name: 'Autocannon Jam',
    description: 'Reroll the attack roll that jams an autocannon',
  },
  edge_when_risc_fail: {
    name: 'RISC Malfunction',
    description: 'Reroll the attack roll that blows up a RISC pulse module',
  },
  edge_when_eject_fails: {
    name: 'Failed Ejection',
    description: 'Reroll a failed ejection roll',
  },
  edge_when_fire: {
    name: 'Burning Hex',
    description: 'Reroll a failed roll to come through a fire unharmed',
  },
  edge_when_breach: {
    name: 'Hull Breach',
    description: 'Reroll a roll that breaches the hull',
  },
  edge_when_aero_alt_loss: {
    name: 'Aero Altitude Loss',
    description: 'Reroll an aerospace altitude-loss check',
  },
  edge_when_aero_explosion: {
    name: 'Aero Critical Explosion',
    description: 'Reroll an aerospace critical explosion result',
  },
  edge_when_aero_ko: {
    name: 'Aero Pilot KO',
    description: 'Reroll an aerospace pilot knockout check',
  },
  edge_when_aero_lucky_crit: {
    name: 'Aero Lucky Crit',
    description: 'Skip or reroll an aerospace lucky critical hit trigger',
  },
  edge_when_aero_nuke_crit: {
    name: 'Aero Nuke Crit',
    description: 'Reroll a nuclear missile SI damage roll',
  },
  edge_when_aero_unit_cargo_lost: {
    name: 'Transport Cargo Lost',
    description: 'Reroll a transported-unit cargo loss check',
  },
};

export const REPRESENTED_BATTLEMECH_EDGE_TRIGGERS = [
  'edge_when_headhit',
  'edge_when_tac',
  'edge_when_ko',
  'edge_when_explosion',
  'edge_when_masc_fails',
  'edge_when_uac_jams_or_malfunctions',
  'edge_when_risc_fail',
  'edge_when_eject_fails',
  'edge_when_breach',
] as const satisfies readonly RepresentedBattleMechEdgeTriggerType[];

/**
 * The triggers whose roll a battle makes. Any crew's knock-out roll takes
 * `edge_when_aero_ko` too (RulesPilot.java:108-109). The two aerospace
 * triggers left out wait for rolls no battle makes.
 */
export const BATTLE_EDGE_TRIGGERS = [
  ...REPRESENTED_BATTLEMECH_EDGE_TRIGGERS,
  'edge_when_fire',
  'edge_when_aero_ko',
  'edge_when_aero_alt_loss',
  'edge_when_aero_explosion',
  'edge_when_aero_lucky_crit',
] as const;

function normalizeEdgePointCount(
  value: number | undefined,
): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.trunc(value));
}

/**
 * A pilot's Edge points for one battle: an explicit count when given, else one
 * for each owned trigger that works. A point is only ever spent on a trigger the pilot owns.
 */
export function deriveEdgePointCountFromPilotAbilities(
  pilotAbilities: readonly string[],
  explicitEdgePoints?: number,
): number | undefined {
  const normalizedExplicitPoints = normalizeEdgePointCount(explicitEdgePoints);
  if (normalizedExplicitPoints !== undefined) {
    return normalizedExplicitPoints;
  }

  const owned = BATTLE_EDGE_TRIGGERS.filter((trigger) =>
    pilotAbilities.includes(trigger),
  ).length;
  return owned > 0 ? owned : undefined;
}

/**
 * Create initial Edge state for a pilot.
 */
export function createEdgeState(edgePoints: number): IEdgeState {
  return {
    maxPoints: edgePoints,
    remainingPoints: edgePoints,
    usageHistory: [],
  };
}

/**
 * Check if a pilot can use Edge for a specific trigger.
 */
export function canUseEdge(
  edgeState: IEdgeState | undefined,
  trigger: EdgeTriggerType,
): boolean {
  if (!edgeState) return false;
  if (edgeState.remainingPoints <= 0) return false;
  return trigger in EDGE_TRIGGERS;
}

/**
 * Use an Edge point. Returns the new Edge state.
 */
export function spendEdgePoint(
  edgeState: IEdgeState,
  trigger: EdgeTriggerType,
  turn: number,
  unitId: string,
  description: string,
): IEdgeState {
  if (edgeState.remainingPoints <= 0) {
    throw new Error('No Edge points remaining');
  }

  return {
    ...edgeState,
    remainingPoints: edgeState.remainingPoints - 1,
    usageHistory: [
      ...edgeState.usageHistory,
      { trigger, turn, unitId, description },
    ],
  };
}

/**
 * Resolve the shared "does this BattleMech Edge trigger spend a point now?"
 * gate for the non-MASC Edge family.
 *
 * This helper deliberately does not pick replacement hit locations, reroll
 * consciousness dice, or reroll critical slots. Runtime resolvers must call it
 * only after their own source-backed condition is known.
 */
export function resolveEdgeBattleMechTrigger(
  options: IResolveEdgeBattleMechTriggerOptions,
): EdgeBattleMechTriggerResolution {
  const {
    description,
    edgeState,
    pilotAbilities,
    shouldTrigger,
    trigger,
    turn,
    unitId,
  } = options;

  if (!shouldTrigger) {
    return {
      used: false,
      trigger,
      edgeState,
      reason: 'condition-not-met',
    };
  }

  if (!pilotAbilities.includes(trigger)) {
    return {
      used: false,
      trigger,
      edgeState,
      reason: 'trigger-not-enabled',
    };
  }

  if (!edgeState || !canUseEdge(edgeState, trigger)) {
    return {
      used: false,
      trigger,
      edgeState,
      reason: 'no-edge-available',
    };
  }

  const nextEdgeState = spendEdgePoint(
    edgeState,
    trigger,
    turn,
    unitId,
    description,
  );
  return {
    used: true,
    trigger,
    edgeState: nextEdgeState,
    edgePointsRemaining: nextEdgeState.remainingPoints,
  };
}

/** A point of Edge that was spent, as an event records it. */
export interface IEdgeSpend {
  readonly edgeTrigger: AircraftEdgeTriggerType;
  readonly edgePointsRemaining: number;
}

/** A pilot's point of Edge on `trigger`, or undefined without one to spend. */
export function spendAircraftEdge(
  unit: {
    readonly abilities?: readonly string[];
    readonly edgePointsRemaining?: number;
  },
  trigger: AircraftEdgeTriggerType,
): IEdgeSpend | undefined {
  const points = unit.edgePointsRemaining ?? 0;
  return unit.abilities?.includes(trigger) && points > 0
    ? { edgeTrigger: trigger, edgePointsRemaining: points - 1 }
    : undefined;
}

/**
 * Edge on a weapon's own check of its attack roll, on a failed ejection, on the
 * roll to come through a fire or on a hull breach: with the trigger and a point
 * left, one is spent and two new dice are rolled (UltraWeaponHandler.java:
 * 223-239, EnergyWeaponHandler.java:83-100, TWGameManager.java:17517-17535,
 * 23608-23640, 30004-30020). The caller judges the new roll as it judged
 * the first. No dice are drawn otherwise.
 */
export function rerollWithEdge(
  unit: {
    readonly id: string;
    readonly abilities?: readonly string[];
    readonly edgePointsRemaining?: number;
  },
  trigger:
    | 'edge_when_uac_jams_or_malfunctions'
    | 'edge_when_risc_fail'
    | 'edge_when_eject_fails'
    | 'edge_when_fire'
    | 'edge_when_breach',
  d6: () => number,
):
  | {
      readonly roll: number;
      readonly edgeTrigger: EdgeTriggerType;
      readonly edgePointsRemaining: number;
    }
  | undefined {
  const points = unit.edgePointsRemaining ?? 0;
  if (!unit.abilities?.includes(trigger) || points <= 0) return undefined;
  return {
    roll: d6() + d6(),
    edgeTrigger: trigger,
    edgePointsRemaining: points - 1,
  };
}
