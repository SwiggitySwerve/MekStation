import type { IHexGrid } from '@/types/gameplay';

import { BASE_HEAT_SINKS } from '@/constants/heat';
import { calculateMovementHeat } from '@/utils/gameplay/movement';
import { weaponAttackDistance } from '@/utils/gameplay/weaponAttackDistance';
import { itemAt } from '@/utils/indexed';

import type { IAITierResourceParameters } from './AITierRegistry';
import type { IBotBehavior, IAIUnitState, IWeapon } from './types';

import { planEffectiveThreshold } from './AIHeatPlanner';
import { weaponAsFiredAt } from './AILoadedWeapon';
import { estimateAIAttackToHit } from './AITargetToHitEstimate';
import { damageAgainst } from './AIWeaponDamage';
import {
  type AttackAI,
  applyHeatBudget,
  type IFireListEntry,
} from './AttackAI';
import { selectPlannableWeapons } from './AttackAIWeaponSelection';
import { heatBudgetBeforeSinks } from './RetreatAI';

export interface IVolleyRules {
  readonly attackAI: AttackAI;
  readonly behavior: IBotBehavior;
  readonly resource: IAITierResourceParameters;
}

/** What a volley is expected to do: each weapon's damage times its odds. */
export function expectedVolleyDamage(
  attacker: IAIUnitState,
  target: IAIUnitState,
  weapons: readonly IWeapon[],
  grid?: IHexGrid,
): number {
  return weapons.reduce(
    (sum, weapon) =>
      sum +
      weapon.damage *
        estimateAIAttackToHit(attacker, target, { weapon, grid })
          .probability2d6,
    0,
  );
}

/** The unit's weapons with the damage each does to `target` as it is fired. */
export function weaponsAgainst(
  unit: IAIUnitState,
  target: IAIUnitState,
): readonly IWeapon[] {
  const distance = weaponAttackDistance(unit, target);
  return unit.weapons.map((weapon) => {
    const shot = weaponAsFiredAt(unit, weapon, distance);
    return { ...shot, damage: damageAgainst(shot, target, unit) };
  });
}

/**
 * A unit that may fire only one group of its weapons (`oneGroupFires`) keeps
 * the group worth the most against `target`, and every weapon in no group.
 */
function withBestGroup(
  attacker: IAIUnitState,
  target: IAIUnitState,
  grid?: IHexGrid,
): IAIUnitState {
  const { oneGroupFires } = attacker;
  if (!oneGroupFires) return attacker;
  const usable = selectPlannableWeapons(attacker, target, { grid });
  const worth = (group: string) =>
    expectedVolleyDamage(
      attacker,
      target,
      usable.filter(({ id }) => oneGroupFires.get(id) === group),
      grid,
    );
  // In a fixed order, so a tie goes the same way every time.
  const groups = [...new Set(oneGroupFires.values())]
    .sort()
    .map((group) => ({ group, worth: worth(group) }));
  const best = groups.reduce(
    (most, next) => (next.worth > most.worth ? next : most),
    itemAt(groups, 0),
  );
  return {
    ...attacker,
    weapons: attacker.weapons.filter(({ id }) => {
      const group = oneGroupFires.get(id);
      return group === undefined || group === best.group;
    }),
  };
}

/**
 * The weapons `attacker` fires at `target` within its heat budget, with
 * the damage and heat of the mode each one fires in.
 */
export function planVolley(
  unit: IAIUnitState,
  target: IAIUnitState,
  { attackAI, behavior, resource }: IVolleyRules,
  grid?: IHexGrid,
): {
  readonly planned: readonly IFireListEntry[];
  readonly weapons: readonly IWeapon[];
} {
  const attacker = withBestGroup(
    { ...unit, weapons: weaponsAgainst(unit, target) },
    target,
    grid,
  );
  // The heat budget: what the sinks remove plus the heat left over that
  // this behavior accepts.
  const movementHeat =
    calculateMovementHeat(attacker.movementType, attacker.hexesMoved) +
    (attacker.standUpHeatThisTurn ?? 0);
  const baseThreshold = heatBudgetBeforeSinks(attacker, behavior);

  // Per `add-ai-resource-planning` (A2) design D2: plan the fire list with
  // ammo-runway conservation and weapon-mode selection. For the inert
  // `Green`/`Regular` block this is the legacy `selectWeapons` order with
  // every weapon in its default mode — byte-identical to pre-A2.
  const heatHeadroom = Math.max(
    0,
    baseThreshold - attacker.heat - movementHeat,
  );
  const planned = attackAI.planFireList(attacker, target, {
    resource,
    heatHeadroom,
    ...(grid !== undefined ? { grid } : {}),
  });
  if (planned.length === 0) {
    return { planned, weapons: [] };
  }

  // Per `add-ai-resource-planning` (A2) design D1: multi-turn heat
  // projection. `planEffectiveThreshold` projects the heat curve assuming
  // the planned fire list repeats each turn and lowers the budget if a
  // shutdown is predicted. `heatLookaheadTurns: 0` (Green/Regular) returns
  // `baseThreshold` unchanged — the legacy single-turn ceiling.
  const perTurnHeatGenerated =
    movementHeat +
    planned.reduce((sum, entry) => sum + entry.mode.effectiveHeat, 0);
  const effectiveThreshold = planEffectiveThreshold(
    baseThreshold,
    attacker.heat,
    attacker.heatDissipation ?? BASE_HEAT_SINKS,
    perTurnHeatGenerated,
    movementHeat,
    // A unit without a heat scale never shuts down from heat.
    attacker.tracksHeat === false ? 0 : resource.heatLookaheadTurns,
  );

  // Per `improve-bot-basic-combat-competence` task 5: the single-turn
  // trim still runs each turn (design D1) — now against the possibly
  // lowered `effectiveThreshold`. `applyHeatBudget` operates on the
  // efficiency-sorted weapon list; the planned modes' heat is folded in
  // via a synthetic weapon list so the trim sees mode-adjusted heat.
  const modeWeapons: readonly IWeapon[] = planned.map((entry) => ({
    ...entry.weapon,
    damage: entry.mode.effectiveDamage,
    heat: entry.mode.effectiveHeat,
  }));
  let trimmed = applyHeatBudget(
    modeWeapons,
    attacker.heat,
    movementHeat,
    effectiveThreshold,
  );
  // Per `add-ai-resource-planning` (A2) scenario "Veteran bot throttles
  // before shutdown": the heat planner culls lower-efficiency weapons, it
  // does not silence the unit — if the planner's lowered budget leaves no
  // weapon that makes heat but the legacy `baseThreshold` would have kept
  // one, the bot still fires its single best one too. Scoped to the
  // planner-over-trim case (`effectiveThreshold < baseThreshold`) so nothing
  // changes when no planner runs.
  if (
    effectiveThreshold < baseThreshold &&
    trimmed.every((weapon) => weapon.heat === 0)
  ) {
    const legacyTrim = applyHeatBudget(
      modeWeapons,
      attacker.heat,
      movementHeat,
      baseThreshold,
    );
    const best = modeWeapons[0];
    if (
      best &&
      !trimmed.includes(best) &&
      legacyTrim.some((weapon) => weapon.heat > 0)
    ) {
      trimmed = [best, ...trimmed];
    }
  }
  return { planned, weapons: trimmed };
}
