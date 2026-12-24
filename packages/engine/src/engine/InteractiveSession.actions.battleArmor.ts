import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { type IBALegAttackSquadDef } from '@/utils/gameplay/battlearmor/baCombat';
import { createLegAttackResolvedEvent } from '@/utils/gameplay/gameEvents/battleArmor';
import { appendEvent } from '@/utils/gameplay/gameSession';

// =============================================================================
// PR-L3 §3 — BA leg-attack action handler (Mek + Vehicle targets)
// =============================================================================

/**
 * Inputs for `applyInteractiveSessionLegAttack`. The action handler is
 * intentionally thin — it does NOT pick the rolled leg, does NOT compute
 * the firing arc, and does NOT apply damage to the target's armor. Those
 * concerns live in `resolveMekLegAttack` / `resolveVehicleLegAttack`
 * (in `packages/engine/src/utils/gameplay/battlearmor/legAttackResolver.ts`) and the
 * downstream damage pipeline that consumes the emitted
 * `LegAttackResolved` event.
 *
 * Callers (the dispatch layer) MUST:
 *   1. confirm the attack is legal (squad in same hex as target, etc.),
 *   2. build `squadDef` with the squad's vibroclaw / myomer flags,
 *   3. supply the pre-resolved `ILegAttackResolution` from the resolver
 *      (carries hit / damage / hitLocation / critModifier).
 */
interface IApplyLegAttackInput {
  readonly session: IGameSession;
  /** Attacker (BA squad) unit id. */
  readonly squadId: string;
  /** Target Mek or Vehicle unit id. */
  readonly targetUnitId: string;
  /**
   * Pre-resolved leg-attack outcome from `resolveMekLegAttack` /
   * `resolveVehicleLegAttack`. The action handler stamps these fields
   * onto the emitted `LegAttackResolved` event.
   */
  readonly resolution: import('@/utils/gameplay/battlearmor/legAttackResolver').ILegAttackResolution;
  /** Surviving troopers in the attacking squad after the resolution. */
  readonly survivingTroopers: number;
}

/**
 * Resolve one BA leg attack from `squadId` against `targetUnitId`.
 *
 * Appends a single `LegAttackResolved` event carrying the pre-resolved
 * outcome. Returns the original session unchanged when the attacking
 * squad or target unit cannot be found.
 *
 * The action handler is intentionally side-effect-free beyond appending
 * the event; damage application to the target's armor pipeline (Mek leg
 * armor or Vehicle arc armor) lives downstream in the dispatch layer
 * that consumes this event. The squad's attack action is considered
 * consumed in BOTH the hit and clean-miss cases.
 */
export function applyInteractiveSessionLegAttack(
  input: IApplyLegAttackInput,
): IGameSession {
  const attackerUnit = input.session.currentState.units[input.squadId];
  const targetUnit = input.session.currentState.units[input.targetUnitId];
  if (!attackerUnit || !targetUnit) return input.session;

  const sequence = input.session.events.length;
  const { turn, phase } = input.session.currentState;
  const event = createLegAttackResolvedEvent(
    input.session.id,
    sequence,
    turn,
    phase,
    input.squadId,
    input.targetUnitId,
    input.resolution.hit,
    input.resolution.damage,
    input.resolution.hitLocation,
    input.resolution.critModifier,
    input.survivingTroopers,
  );

  return appendEvent(input.session, event);
}

// Re-export the squad-def type so callers can build it without reaching
// into `@/utils/gameplay/battlearmor/baCombat` directly. Mirrors the IBASwarmFireSquadDef
// re-export pattern established by PR-L2.
export type { IBALegAttackSquadDef };
