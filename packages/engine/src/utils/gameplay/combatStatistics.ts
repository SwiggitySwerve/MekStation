/**
 * Combat Statistics Projection Functions
 * Aggregate combat statistics from game events.
 *
 * @spec openspec/specs/combat-analytics/spec.md
 */

import { IGameEvent, GameEventType } from '@/types/gameplay';

import {
  getAttackResolvedPayload,
  getDamageAppliedPayload,
  getUnitDestroyedPayload,
} from './eventPayloads';

/**
 * Matrix key for damage with no attributable source. The key is kept for
 * compatibility with existing consumers; the UI labels it "Unattributed"
 * because a missing source does not prove self or environment damage.
 *
 * @spec openspec/specs/combat-analytics/spec.md (Damage Matrix Projection)
 */
export const UNATTRIBUTED_DAMAGE_SOURCE = 'Self/Environment';

/**
 * How a DamageApplied event's source was determined.
 *
 * @spec openspec/specs/combat-analytics/spec.md (Damage Matrix Projection)
 */
export enum DamageCreditBasis {
  /** The event named its source (`sourceUnitId`). Always wins. */
  Explicit = 'explicit',
  /**
   * Legacy sourceless event inside the damage chain of the successful
   * AttackResolved that directly precedes it against the same target, turn
   * and phase.
   */
  InferredFromAttack = 'inferred-from-attack',
  /** No explicit source and no reliable attack association. */
  Unattributed = 'unattributed',
}

/**
 * Source credit for one DamageApplied event.
 *
 * @spec openspec/specs/combat-analytics/spec.md (Damage Matrix Projection)
 */
export interface IDamageCredit {
  readonly targetId: string;
  readonly damage: number;
  readonly sourceUnitId: string | undefined;
  readonly basis: DamageCreditBasis;
}

export interface IDamageMatrix {
  readonly matrix: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly totalDealt: ReadonlyMap<string, number>;
  readonly totalReceived: ReadonlyMap<string, number>;
  /** Portion of each source's `totalDealt` credited by inference. */
  readonly inferredDealt: ReadonlyMap<string, number>;
  /** Sum of inferred credit across all sources. */
  readonly inferredTotal: number;
  /** Damage left under {@link UNATTRIBUTED_DAMAGE_SOURCE}. */
  readonly unattributedTotal: number;
}

export interface IKillCredit {
  readonly killerId: string | undefined;
  readonly victimId: string;
  readonly turn: number;
}

export interface IUnitPerformance {
  readonly unitId: string;
  readonly damageDealt: number;
  readonly damageReceived: number;
  readonly kills: number;
  readonly survived: boolean;
}

interface IOpenHitChain {
  readonly attackerId: string;
  readonly targetId: string;
  readonly turn: number;
  readonly phase: IGameEvent['phase'];
}

/** Events a weapon hit emits on its target before criticals or PSRs. */
const HIT_CHAIN_EVENT_TYPES: ReadonlySet<GameEventType> = new Set([
  GameEventType.DamageApplied,
  GameEventType.LocationDestroyed,
  GameEventType.TransferDamage,
]);

function continuesHitChain(event: IGameEvent, chain: IOpenHitChain): boolean {
  if (!HIT_CHAIN_EVENT_TYPES.has(event.type)) return false;
  if (event.turn !== chain.turn || event.phase !== chain.phase) return false;
  const unitId = (event.payload as { readonly unitId?: unknown } | undefined)
    ?.unitId;
  return unitId === chain.targetId;
}

/**
 * Credit every DamageApplied event to a source. An explicit `sourceUnitId`
 * always wins. A sourceless event is credited to the attacker only while it
 * sits in the unbroken damage chain (DamageApplied, LocationDestroyed,
 * TransferDamage on that target, same turn and phase) of a successful
 * AttackResolved. Any other event, such as a critical, ammo explosion, PSR,
 * fall, heat or another attack, closes the chain; later sourceless damage is
 * Unattributed.
 *
 * @spec openspec/specs/combat-analytics/spec.md (Damage Matrix Projection)
 */
export function projectDamageCredits(
  events: readonly IGameEvent[],
): readonly IDamageCredit[] {
  const credits: IDamageCredit[] = [];
  let chain: IOpenHitChain | undefined;

  for (const event of events) {
    const attack = getAttackResolvedPayload(event);
    if (attack) {
      chain = attack.hit
        ? {
            attackerId: attack.attackerId,
            targetId: attack.targetId,
            turn: event.turn,
            phase: event.phase,
          }
        : undefined;
      continue;
    }

    if (chain && !continuesHitChain(event, chain)) chain = undefined;

    const payload = getDamageAppliedPayload(event);
    if (!payload) continue;

    const basis =
      payload.sourceUnitId !== undefined
        ? DamageCreditBasis.Explicit
        : chain
          ? DamageCreditBasis.InferredFromAttack
          : DamageCreditBasis.Unattributed;
    credits.push({
      targetId: payload.unitId,
      damage: payload.damage,
      sourceUnitId:
        basis === DamageCreditBasis.Explicit
          ? payload.sourceUnitId
          : chain?.attackerId,
      basis,
    });
  }

  return credits;
}

export function projectDamageMatrix(
  events: readonly IGameEvent[],
): IDamageMatrix {
  const matrix = new Map<string, Map<string, number>>();
  const totalDealt = new Map<string, number>();
  const totalReceived = new Map<string, number>();
  const inferredDealt = new Map<string, number>();
  let inferredTotal = 0;
  let unattributedTotal = 0;

  for (const credit of projectDamageCredits(events)) {
    const sourceId = credit.sourceUnitId ?? UNATTRIBUTED_DAMAGE_SOURCE;
    const { targetId, damage } = credit;

    if (credit.basis === DamageCreditBasis.InferredFromAttack) {
      inferredDealt.set(sourceId, (inferredDealt.get(sourceId) ?? 0) + damage);
      inferredTotal += damage;
    } else if (credit.basis === DamageCreditBasis.Unattributed) {
      unattributedTotal += damage;
    }

    if (!matrix.has(sourceId)) {
      matrix.set(sourceId, new Map());
    }
    const sourceMap = matrix.get(sourceId)!;
    sourceMap.set(targetId, (sourceMap.get(targetId) ?? 0) + damage);

    totalDealt.set(sourceId, (totalDealt.get(sourceId) ?? 0) + damage);
    totalReceived.set(targetId, (totalReceived.get(targetId) ?? 0) + damage);
  }

  return {
    matrix: new Map(
      Array.from(matrix.entries()).map(([key, value]) => [key, new Map(value)]),
    ),
    totalDealt: new Map(totalDealt),
    totalReceived: new Map(totalReceived),
    inferredDealt: new Map(inferredDealt),
    inferredTotal,
    unattributedTotal,
  };
}

export function projectKillCredits(
  events: readonly IGameEvent[],
): readonly IKillCredit[] {
  const credits: IKillCredit[] = [];

  for (const event of events) {
    if (event.type !== GameEventType.UnitDestroyed) continue;

    const payload = getUnitDestroyedPayload(event);
    if (!payload) continue;

    credits.push({
      killerId: payload.killerUnitId,
      victimId: payload.unitId,
      turn: event.turn,
    });
  }

  return credits;
}

export function projectUnitPerformance(
  events: readonly IGameEvent[],
  unitId: string,
): IUnitPerformance {
  let damageDealt = 0;
  let damageReceived = 0;
  let kills = 0;
  let survived = true;

  for (const credit of projectDamageCredits(events)) {
    if (credit.sourceUnitId === unitId) damageDealt += credit.damage;
    if (credit.targetId === unitId) damageReceived += credit.damage;
  }

  for (const event of events) {
    if (event.type === GameEventType.UnitDestroyed) {
      const payload = getUnitDestroyedPayload(event);
      if (!payload) continue;

      if (payload.killerUnitId === unitId) {
        kills++;
      }

      if (payload.unitId === unitId) {
        survived = false;
      }
    }
  }

  return {
    unitId,
    damageDealt,
    damageReceived,
    kills,
    survived,
  };
}
