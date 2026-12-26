import type {
  IAmmoConsumedPayload,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IHeatPayload,
  IHitGroup,
  ILocationDestroyedPayload,
  IMovementDeclaredPayload,
  IMovementInterruptedPayload,
  IPilotHitPayload,
  IPSRResolvedPayload,
} from '@/types/gameplay';

import { unitLocationDisplayLabel } from '@/components/campaign/campaignStatusLabels';
import {
  criticalOutcome,
  knockedOutWords,
} from '@/components/gameplay/damageFeedback';
import { damageLocationShortLabel } from '@/components/gameplay/effects/damageEffectHelpers';
import { vehicleHitPlaceLabel } from '@/components/gameplay/recordSheetLiveFacts';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { isArcArmorKey } from '@/utils/gameplay/aerospace/state';
import { isCoolantPodBin } from '@/utils/gameplay/ammoTracking/state';
import { pilotAfterHit } from '@/utils/gameplay/crewSeats';
import { trooperIndexOf } from '@/utils/gameplay/infantry/smallUnitLocations';

/** Steps with nothing to tell on their own: their action or result has a row. */
const FOLDED: ReadonlySet<GameEventType> = new Set([
  GameEventType.GameStarted,
  GameEventType.TurnStarted,
  GameEventType.TurnEnded,
  GameEventType.PhaseChanged,
  GameEventType.MovementLocked,
  GameEventType.AttackLocked,
  GameEventType.AttacksRevealed,
  GameEventType.AmmoConsumed,
  GameEventType.PhysicalAttackDeclared,
  GameEventType.PhysicalAttackLocked,
  GameEventType.PSRTriggered,
  // The order to withdraw that follows it has the row.
  GameEventType.ForcedWithdrawalTriggered,
]);

export const finite = (...values: unknown[]): boolean =>
  values.every((value) => Number.isFinite(value));

export const place = (location: unknown): string | undefined =>
  typeof location === 'string'
    ? (damageLocationShortLabel(location) ?? undefined)
    : undefined;

/** The same for the target of a shot or blow, which may be a vehicle, an
 * aircraft or a trooper of a squad. */
const placeHit = (location: unknown): string | undefined =>
  place(location) ??
  vehicleHitPlaceLabel(location) ??
  (typeof location === 'string' &&
  (trooperIndexOf(location) !== undefined || isArcArmorKey(location))
    ? unitLocationDisplayLabel(location)
    : undefined);

/** "20 RT" or "20 Turret", or whichever half was recorded. */
export const damageAt = (
  damage: unknown,
  location: unknown,
): string | undefined =>
  [finite(damage) ? damage : undefined, placeHit(location)]
    .filter((part) => part !== undefined)
    .join(' ') || undefined;

/** Where a shot's groups landed: "4 LA, 2 RT". */
export function groupsAt(groups: readonly IHitGroup[]): string {
  const byPlace = new Map<string, number>();
  for (const { damage, location } of groups) {
    const at = placeHit(location) ?? 'cover';
    byPlace.set(at, (byPlace.get(at) ?? 0) + damage);
  }
  return [...byPlace].map(([at, damage]) => `${damage} ${at}`).join(', ');
}

type Payload = Readonly<Record<string, unknown>>;

const payloadOf = (event: IGameEvent | undefined): Payload =>
  (event?.payload ?? {}) as Payload;

/** Pilot wounds as the log writes them: "2/6", then "unconscious" or "killed". */
export function woundsAt(hit: IPilotHitPayload): string {
  const { hits, killed } = pilotAfterHit(hit);
  return [
    `${hits}/6`,
    killed && 'killed',
    hit.knockedOutRoles?.length
      ? `${knockedOutWords(hit)} unconscious`
      : !killed && knockedOutWords(hit) && 'unconscious',
  ]
    .filter(Boolean)
    .join(' ');
}

/** What a fall, a slide or a move's damage did to its own unit. */
export interface IAftermath {
  /** The last event told here; `from - 1` when there is none. */
  readonly last: number;
  /** The events told here, without the turns a fall causes. */
  readonly told: readonly number[];
  /** Damage by place: "5 LT, 3 RA destroyed". */
  readonly damage?: string;
  /** Criticals and lost locations, in words the log draws icons for. */
  readonly notes: readonly string[];
  readonly wounds?: string;
}

/**
 * The run of one unit's own damage, criticals, facing turn and wound that
 * starts at `from`. Anything else ends the run and keeps a row of its own, as
 * do ammunition explosions and the unit's destruction.
 */
export function aftermath(
  events: readonly IGameEvent[],
  from: number,
  unitId: string,
): IAftermath {
  const damage = new Map<string, { sum: number; mark: string }>();
  const destroyed: string[] = [];
  const notes: string[] = [];
  const told: number[] = [];
  let wounds: string | undefined;
  let last = from - 1;

  for (let i = from; i < events.length; i++) {
    if (events[i].turn !== events[from].turn) break;
    const event = events[i];
    if (FOLDED.has(event.type)) continue;
    const payload = payloadOf(event);
    if (payload.unitId !== unitId) break;
    if (event.type === GameEventType.DamageApplied) {
      const hit = event.payload as IDamageAppliedPayload;
      const at = place(hit.location);
      if (!at || !finite(hit.damage) || hit.structureRemaining === undefined)
        break;
      const before = damage.get(at) ?? { sum: 0, mark: '' };
      damage.set(at, {
        sum: before.sum + hit.damage,
        mark: hit.locationDestroyed
          ? ' destroyed'
          : hit.armorRemaining === 0 && !before.mark
            ? ' armor gone'
            : before.mark,
      });
    } else if (event.type === GameEventType.LocationDestroyed) {
      const lost = event.payload as ILocationDestroyedPayload;
      for (const location of [lost.location, lost.cascadedTo]) {
        const at = place(location);
        if (at) destroyed.push(at);
      }
    } else if (event.type === GameEventType.CriticalHitResolved) {
      const critical = event.payload as ICriticalHitResolvedPayload;
      if (!critical.componentName) break;
      notes.push(`${critical.componentName} ${criticalOutcome(critical)}`);
    } else if (event.type === GameEventType.ComponentDestroyed) {
      const name = payload.componentName;
      if (typeof name !== 'string') break;
      if (!notes.some((note) => note.startsWith(`${name} `)))
        notes.push(`${name} destroyed`);
    } else if (event.type === GameEventType.CriticalHit) {
      // Only the announcement of the result that follows it.
      if (events[i + 1]?.type !== GameEventType.CriticalHitResolved) break;
    } else if (event.type === GameEventType.PilotHit) {
      const wound = event.payload as IPilotHitPayload;
      if (!finite(wound.totalWounds)) break;
      wounds = woundsAt(wound);
    } else if (
      event.type !== GameEventType.FacingChanged &&
      event.type !== GameEventType.TransferDamage
    ) {
      break;
    }
    if (event.type !== GameEventType.FacingChanged) told.push(i);
    last = i;
  }

  for (const at of destroyed) {
    if (!damage.get(at)?.mark.includes('destroyed'))
      notes.push(`${at} destroyed`);
  }
  return {
    last,
    told,
    damage:
      [...damage]
        .map(([at, { sum, mark }]) => `${sum} ${at}${mark}`)
        .join(', ') || undefined,
    notes,
    wounds,
  };
}

/** The `UnitFell` that a fall's stopped move leads straight to. */
export function fallAfter(
  events: readonly IGameEvent[],
  index: number,
): number | undefined {
  const { cause, unitId } = payloadOf(events[index]);
  if (cause !== 'fall') return undefined;
  let next = index + 1;
  while (events[next] && FOLDED.has(events[next].type)) next++;
  return events[next]?.type === GameEventType.UnitFell &&
    events[next].turn === events[index].turn &&
    payloadOf(events[next]).unitId === unitId
    ? next
    : undefined;
}

/** A move's damage outside a fall or slide: shots and kicks tell their own. */
export function isMoveDamage(event: IGameEvent): boolean {
  return (
    event.type === GameEventType.DamageApplied &&
    event.phase === GamePhase.Movement
  );
}

/**
 * The events with each order's MP and kind as that order really went, where
 * the record says: a stopped move spent less than declared and may have been
 * no run yet, and an order given after a fall records the whole turn's MP.
 */
export function withMpSpent(
  events: readonly IGameEvent[],
): readonly IGameEvent[] {
  const made = [...events];
  /** Each unit's latest order, and the turn's MP before and after it. */
  const orders = new Map<
    string,
    { readonly index: number; readonly before: number; readonly after: number }
  >();
  const record = (
    unitId: string,
    index: number,
    before: number,
    after: number,
    kind?: Pick<IMovementInterruptedPayload, 'movementType'>,
  ): void => {
    orders.set(unitId, { index, before, after });
    const event = events[index];
    made[index] = {
      ...event,
      payload: { ...event.payload, ...kind, mpUsed: after - before },
    } as IGameEvent;
  };
  events.forEach((event, index) => {
    const { unitId } = payloadOf(event);
    if (typeof unitId !== 'string') return;
    const order = orders.get(unitId);
    if (event.type === GameEventType.MovementDeclared) {
      const { mpUsed, afterFall } = event.payload as IMovementDeclaredPayload;
      if (finite(mpUsed))
        record(unitId, index, afterFall && order ? order.after : 0, mpUsed);
    } else if (event.type === GameEventType.MovementInterrupted && order) {
      const { mpSpent, movementType } =
        event.payload as IMovementInterruptedPayload;
      if (mpSpent !== undefined && finite(mpSpent))
        record(
          unitId,
          order.index,
          order.before,
          mpSpent,
          movementType && { movementType },
        );
    }
  });
  return made;
}

/** A check a failed one made moot: it fails too, or is never rolled. */
function isMootCheck(now: IGameEvent, previous: IGameEvent): boolean {
  const check = now.payload as IPSRResolvedPayload;
  const before = previous.payload as IPSRResolvedPayload;
  return (
    previous.type === GameEventType.PSRResolved &&
    before.passed === false &&
    before.unitId === check.unitId &&
    check.passed === false &&
    (check.automaticFailure === true ||
      (check.roll === 0 && check.targetNumber === 0))
  );
}

/** Damage that only repeats what its own shot, kick or punch already reported.
 * Each reported hit is repeated once: a second equal hit is news. */
export function repeatsShot(
  events: readonly IGameEvent[],
  index: number,
  hit: IDamageAppliedPayload,
): boolean {
  let at = index - 1;
  while (events[at]?.type === GameEventType.DamageApplied) at--;
  const source = events[at];
  if (
    source?.type !== GameEventType.AttackResolved &&
    source?.type !== GameEventType.PhysicalAttackResolved
  )
    return false;
  const shot = source.payload as
    | (Partial<IDamageAppliedPayload> & {
        readonly targetId?: string;
        readonly hitGroups?: readonly IHitGroup[];
      })
    | null;
  if (shot?.targetId !== hit.unitId) return false;
  const same = ({ damage, location }: Partial<IDamageAppliedPayload>) =>
    damage === hit.damage && location === hit.location;
  const reported = (shot.hitGroups?.length ? shot.hitGroups : [shot]).filter(
    same,
  ).length;
  const told = events
    .slice(at + 1, index)
    .filter((event) => same((event.payload ?? {}) as IDamageAppliedPayload));
  return told.length < reported;
}

export function isHeat(event: IGameEvent): boolean {
  return (
    event.type === GameEventType.HeatGenerated ||
    event.type === GameEventType.HeatDissipated
  );
}

/** One unit's run of heat events: what it gained and where it ended. */
export function heatRun(
  events: readonly IGameEvent[],
  start: number,
): { readonly last: number; readonly result: string } | undefined {
  const { unitId } = (events[start].payload ?? {}) as Partial<IHeatPayload>;
  let gained = 0;
  let last = start - 1;
  for (let i = start; i < events.length && isHeat(events[i]); i++) {
    const heat = events[i].payload as Partial<IHeatPayload> | null;
    if (
      !heat ||
      heat.unitId !== unitId ||
      events[i].turn !== events[start].turn ||
      !finite(heat.amount, heat.newTotal)
    )
      break;
    gained += Math.max(0, heat.amount!);
    last = i;
  }
  if (last < start) return undefined;
  const { newTotal } = events[last].payload as IHeatPayload;
  return { last, result: `${gained ? `+${gained} ` : ''}→ ${newTotal}` };
}

/** The event that ends each kind of volley. */
const RESULT_OF: Partial<Record<GameEventType, GameEventType>> = {
  [GameEventType.AttackDeclared]: GameEventType.AttackResolved,
  [GameEventType.HexAttackDeclared]: GameEventType.HexAttackResolved,
};

/** Whether a declared volley has its results. Until then it is news of its own:
 * a live battle shows what was aimed before the shots land. */
function isResolved(events: readonly IGameEvent[], index: number): boolean {
  const { turn, payload, type } = events[index];
  const attackerId = (payload as { readonly attackerId?: string } | null)
    ?.attackerId;
  for (let i = index + 1; events[i]?.turn === turn; i++) {
    const later = events[i];
    if (
      later.type === RESULT_OF[type] &&
      (later.payload as { readonly attackerId?: string } | null)?.attackerId ===
        attackerId
    )
      return true;
  }
  return false;
}

/** Whether the previous row already tells this event. */
export function isRetold(
  events: readonly IGameEvent[],
  index: number,
): boolean {
  const event = events[index];
  const previous = events[index - 1];
  if (RESULT_OF[event.type]) return isResolved(events, index);
  // No shot's row tells that a coolant pod was used.
  if (event.type === GameEventType.AmmoConsumed) {
    // A damaged record may have no payload.
    const spent = event.payload as Partial<IAmmoConsumedPayload> | null;
    return !isCoolantPodBin({ weaponType: spent?.weaponType ?? '' });
  }
  if (FOLDED.has(event.type)) return true;
  // Letting go: the row of the swarm's end tells it.
  if (
    event.type === GameEventType.PhysicalAttackResolved &&
    payloadOf(event).attackType === 'stop-swarm' &&
    events[index + 1]?.type === GameEventType.SwarmDismounted
  )
    return true;
  if (!previous) return false;
  if (event.type === GameEventType.SwarmAttached)
    return (
      previous.type === GameEventType.PhysicalAttackResolved &&
      payloadOf(previous).attackType === 'swarm' &&
      payloadOf(previous).attackerId === payloadOf(event).unitId
    );
  if (event.type === GameEventType.PSRResolved && event.payload)
    return isMootCheck(event, previous);
  // The bog-down row already says the unit is stuck.
  if (event.type === GameEventType.UnitStuck)
    return (
      previous.type === GameEventType.MovementInterrupted &&
      payloadOf(previous).cause === 'bog-down' &&
      payloadOf(previous).unitId === payloadOf(event).unitId
    );
  if (event.type === GameEventType.DamageApplied) {
    const hit = event.payload as IDamageAppliedPayload | null;
    return (
      !!hit &&
      !hit.locationDestroyed &&
      hit.armorRemaining > 0 &&
      repeatsShot(events, index, hit)
    );
  }
  const now = event.payload as Record<string, unknown> | null;
  const before = previous.payload as Record<string, unknown> | null;
  if (!now || !before || now.unitId !== before.unitId) return false;
  if (event.type === GameEventType.ComponentDestroyed)
    return (
      previous.type === GameEventType.CriticalHitResolved &&
      before.destroyed === true &&
      now.location === before.location
    );
  if (event.type === GameEventType.LocationDestroyed)
    return (
      previous.type === GameEventType.DamageApplied &&
      before.locationDestroyed === true &&
      now.location === before.location &&
      !now.cascadedTo
    );
  return false;
}
