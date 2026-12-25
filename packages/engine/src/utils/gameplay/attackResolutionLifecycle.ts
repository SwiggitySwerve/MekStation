import type {
  IAttackDeclaredPayload,
  IGameEvent,
  IGameState,
  IUnitGameState,
  IWeaponAttack,
  IWeaponAttackData,
} from '@/types/gameplay';
import type { IIndirectFireSpotterSelectedPayload } from '@/types/gameplay/IndirectFireInterfaces';

import { GameEventType } from '@/types/gameplay';

import { NOT_FOLDED, readFoldRevision } from './gameState/foldRevision';
import {
  appendUniqueId,
  scanTurnAttackLifecycle,
  type IDeclaredAttackLifecycle,
} from './turnAttackEvents';
export type {
  IDeclaredWeaponLifecycleSlot,
  IDeclaredAttackLifecycle,
} from './turnAttackEvents';

export interface ITurnAttackLifecycle {
  readonly declarations: readonly IDeclaredAttackLifecycle[];
}

type TurnWeaponUsageUnitState = Pick<IUnitGameState, 'weaponsFiredThisTurn'>;

interface ITurnWeaponUsage {
  readonly offensiveWeaponIds: readonly string[];
  readonly amsWeaponIds: readonly string[];
  readonly attackedThisTurn: boolean;
  readonly effectiveWeaponsFiredThisTurn: readonly string[];
}

interface ITurnWeaponUsageByUnit {
  readonly turn: number;
  readonly offensiveWeaponIdsByUnit: Readonly<
    Record<string, readonly string[]>
  >;
  readonly amsWeaponIdsByUnit: Readonly<Record<string, readonly string[]>>;
  readonly attackingUnitIds: ReadonlySet<string>;
  readonly byUnit: Readonly<Record<string, ITurnWeaponUsage>>;
}

const EMPTY_EVENTS: readonly IGameEvent[] = Object.freeze([]);
const EMPTY_IDS: readonly string[] = Object.freeze([]);
const EMPTY_USAGE: ITurnWeaponUsage = Object.freeze({
  offensiveWeaponIds: EMPTY_IDS,
  amsWeaponIds: EMPTY_IDS,
  attackedThisTurn: false,
  effectiveWeaponsFiredThisTurn: EMPTY_IDS,
});
const INDIRECT_COMPANION_TYPES = new Set<GameEventType>([
  GameEventType.IndirectFireSpotterSelected,
  GameEventType.IndirectFireForwardObserver,
  GameEventType.IndirectFireNarcOverride,
]);

/**
 * Pure turn-scoped attack resolution lifecycle analyzer.
 *
 * Pairs each `AttackDeclared` event's weapon slots in event-log order against
 * subsequent same-turn `AttackResolved` and resolution-stage `AttackInvalid`
 * outcomes (`OutOfAmmo`, resolution `SameHex`, post-lock `WeaponDestroyed` /
 * `WeaponJammed`). Unrelated declaration-time `AttackInvalid` events and
 * events prior to a declaration are never treated as resolutions.
 */
export function analyzeTurnAttackLifecycle(
  events: readonly IGameEvent[],
  turn: number,
  syntheticDeclaration?: IGameEvent,
): ITurnAttackLifecycle {
  const { declarations } = scanTurnAttackLifecycle(
    events,
    turn,
    syntheticDeclaration,
  );
  return { declarations };
}

/**
 * Pure single-traversal turn weapon-usage projection for all units in `turn`.
 *
 * Shared owner for multi-unit spotter evaluation and per-unit usage queries.
 * MegaMek 48fcb2f64: `Entity.java:11990-11998` (`isAttackingThisTurn`),
 * `Entity.java:5508-5522` (`weaponFiredFrom`), `StreakHandler.java:181-185`,
 * `MissileWeaponHandler.java:592-608`.
 */
export function deriveTurnWeaponUsageForAllUnits(
  events: readonly IGameEvent[],
  turn: number,
  units?: Readonly<Record<string, TurnWeaponUsageUnitState>>,
): ITurnWeaponUsageByUnit {
  const { declarations, amsWeaponIdsByUnit } = scanTurnAttackLifecycle(
    events,
    turn,
  );
  const offensiveWeaponIdsByUnit: Record<string, string[]> =
    Object.create(null);
  for (const decl of declarations) {
    if (decl.wholeAttackRejected) continue;
    for (const slot of decl.slots) {
      if (slot.status !== 'rejected') {
        appendUniqueId(
          offensiveWeaponIdsByUnit,
          decl.attackerId,
          slot.weaponId,
        );
      }
    }
  }

  const unitIds = new Set<string>([
    ...Object.keys(offensiveWeaponIdsByUnit),
    ...Object.keys(amsWeaponIdsByUnit),
    ...(units ? Object.keys(units) : []),
  ]);
  const byUnit: Record<string, ITurnWeaponUsage> = Object.create(null);
  const attackingUnitIds = new Set<string>();
  for (const unitId of unitIds) {
    const offensiveWeaponIds = offensiveWeaponIdsByUnit[unitId] ?? EMPTY_IDS;
    const amsWeaponIds = amsWeaponIdsByUnit[unitId] ?? EMPTY_IDS;
    const amsSet = new Set(amsWeaponIds);
    const residualIds = (units?.[unitId]?.weaponsFiredThisTurn ?? []).filter(
      (id): id is string => typeof id === 'string' && id.length > 0,
    );
    const attackedThisTurn =
      offensiveWeaponIds.length > 0 ||
      residualIds.some((id) => !amsSet.has(id));
    const effectiveWeaponsFiredThisTurn = Array.from(
      new Set([...offensiveWeaponIds, ...amsWeaponIds, ...residualIds]),
    );
    byUnit[unitId] = {
      offensiveWeaponIds,
      amsWeaponIds,
      attackedThisTurn,
      effectiveWeaponsFiredThisTurn,
    };
    if (attackedThisTurn) attackingUnitIds.add(unitId);
  }

  return {
    turn,
    offensiveWeaponIdsByUnit,
    amsWeaponIdsByUnit,
    attackingUnitIds,
    byUnit,
  };
}

/**
 * Pure single-unit turn weapon-usage derivation layered on the turn attack
 * lifecycle owner. Preserves `IGameState` / v1+v2 replay digests unchanged.
 */
export function deriveTurnWeaponUsage(
  events: readonly IGameEvent[],
  turn: number,
  unitId: string,
  unitState?: TurnWeaponUsageUnitState,
): ITurnWeaponUsage {
  const summary = deriveTurnWeaponUsageForAllUnits(
    events,
    turn,
    unitState !== undefined ? { [unitId]: unitState } : undefined,
  );
  return summary.byUnit[unitId] ?? EMPTY_USAGE;
}

/**
 * Resolve the event log backing `gameState`, preferring explicit `events` and
 * falling back to the read-only `foldRevision` WeakMap stamp without adding
 * fields to `IGameState`.
 */
export function resolveEventsForState(
  gameState: IGameState | null | undefined,
  explicitEvents?: readonly IGameEvent[],
): readonly IGameEvent[] {
  if (explicitEvents !== undefined) return explicitEvents;
  const rev = gameState ? readFoldRevision(gameState) : undefined;
  if (rev === undefined || rev === NOT_FOLDED) return EMPTY_EVENTS;
  return rev.events.length === rev.length
    ? rev.events
    : rev.events.slice(0, rev.length);
}

/** Resolve before copying state for a projection, which loses its fold stamp. */
export function attackingUnitIdsForState(
  state: IGameState,
  events?: readonly IGameEvent[],
): ReadonlySet<string> {
  return deriveTurnWeaponUsageForAllUnits(
    resolveEventsForState(state, events),
    state.turn,
    state.units,
  ).attackingUnitIds;
}

export function getDeclaredAttackLifecycle(
  events: readonly IGameEvent[],
  attackEvent: IGameEvent,
): IDeclaredAttackLifecycle | undefined {
  if (attackEvent.type !== GameEventType.AttackDeclared) return undefined;
  return analyzeTurnAttackLifecycle(
    events,
    attackEvent.turn,
    attackEvent,
  ).declarations.find(
    (entry) =>
      entry.declarationEvent === attackEvent ||
      entry.declarationEvent.id === attackEvent.id,
  );
}

export function isExplicitIndirectWeapon(
  payload: IAttackDeclaredPayload,
  weaponData: IWeaponAttackData | undefined,
  weaponId: string,
): boolean {
  // The declaration is read too: an inferno shot resolves in the Heat mode.
  return (
    weaponData?.mode === 'Indirect' ||
    payload.weaponModes?.[weaponId] === 'Indirect' ||
    payload.weaponAttacks?.some(
      (declared) =>
        declared.weaponId === weaponId && declared.mode === 'Indirect',
    ) === true
  );
}

export function selectIndirectVolleyWeaponIds(
  weapons: readonly Pick<IWeaponAttack, 'weaponId' | 'mode'>[],
): readonly string[] {
  const indirect = weapons.filter((w) => w.mode === 'Indirect');
  const selected = indirect.length > 0 ? indirect : weapons;
  return Array.from(new Set(selected.map((w) => w.weaponId).filter(Boolean)));
}

/**
 * Finds the `IndirectFireSpotterSelected` payload bound to the specific
 * `attackEvent`, turn, attacker, and `weaponId`. Only inspects the contiguous
 * indirect-fire companion events emitted immediately after `attackEvent` in
 * the same turn, preventing cross-turn or cross-declaration leakage onto
 * Direct fire. Preserves legacy compatibility for pre-A6d recorded volleys
 * where only `weapons[0]` carried a companion event when the weapon itself is
 * explicitly marked `Indirect`.
 */
export function findBoundIndirectSpotter(
  events: readonly IGameEvent[],
  attackEvent: IGameEvent,
  weaponId: string,
  isExplicitIndirect: boolean,
): IIndirectFireSpotterSelectedPayload | undefined {
  const declarationIndex = events.findIndex(
    (c) => c === attackEvent || c.id === attackEvent.id,
  );
  if (declarationIndex === -1) return undefined;

  const { attackerId } = attackEvent.payload as IAttackDeclaredPayload;
  let legacyFallback: IIndirectFireSpotterSelectedPayload | undefined;

  for (let i = declarationIndex + 1; i < events.length; i++) {
    const candidate = events[i]!;
    if (candidate.turn !== attackEvent.turn) break;
    if (!INDIRECT_COMPANION_TYPES.has(candidate.type)) break;
    if (candidate.type !== GameEventType.IndirectFireSpotterSelected) continue;

    const spotterPayload =
      candidate.payload as IIndirectFireSpotterSelectedPayload;
    if (spotterPayload.attackerId !== attackerId) continue;
    if (spotterPayload.weaponId === weaponId) return spotterPayload;
    if (isExplicitIndirect && legacyFallback === undefined) {
      legacyFallback = spotterPayload;
    }
  }

  return legacyFallback;
}
