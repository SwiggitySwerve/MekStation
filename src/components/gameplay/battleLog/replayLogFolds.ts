import type {
  IDamageAppliedPayload,
  IGameEvent,
  IHeatPayload,
  IHitGroup,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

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
]);

export const finite = (...values: unknown[]): boolean =>
  values.every((value) => Number.isFinite(value));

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
  if (FOLDED.has(event.type)) return true;
  if (!previous) return false;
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
