/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 *
 * Independent oracles for the bounded casualty model. Casualties are read
 * from the event log (UnitDestroyed, PilotHit), never from the scheduler,
 * and every window's activation order is predicted from those facts, the
 * recorded first side, roster order and positions. The scheduler is then
 * compared with the prediction while the window is open, and with the
 * consumed slots once resolution has started.
 *
 * Model bounds the oracles rely on, each asserted rather than assumed:
 * no shutdown, ejection, retreat or withdrawal; no early physical window;
 * no displacement (punches only), so positions after movement are fixed.
 */
import { isDeepStrictEqual } from 'node:util';

import {
  GameEventType as Event,
  GamePhase as Phase,
  type IGameEvent,
  type IGameSession,
  type IPhaseChangedPayload,
} from '@/types/gameplay';
import { PILOT_DEATH_WOUND_THRESHOLD } from '@/utils/gameplay/damage/constants';
import {
  canAdvancePhase,
  getActivePhaseUnitId,
  getPhaseActivationOrder,
} from '@/utils/gameplay/gameSessionCore';
import { hexDistance } from '@/utils/gameplay/hexMath';

import {
  ACTION_PHASES,
  SLOT_EVENTS,
} from './sequencedTurnModel.invariants.test-helpers';

export type Casualty = 'destroyed' | 'unconscious';

/** Commands only the acting unit issues. */
const UNIT_COMMANDS: ReadonlySet<Event> = new Set([
  ...SLOT_EVENTS,
  Event.MovementDeclared,
  Event.AttackDeclared,
  Event.PhysicalAttackDeclared,
]);
/** Any of these in a window means its resolution has started. */
const RESOLUTION_EVENTS: ReadonlySet<Event> = new Set([
  Event.AmmoConsumed,
  Event.AttackResolved,
  Event.PhysicalAttackResolved,
  Event.DamageApplied,
  Event.PilotHit,
  Event.UnitDestroyed,
]);

interface IPilotHitFacts {
  readonly unitId: string;
  readonly totalWounds: number;
  readonly consciousnessCheckRequired: boolean;
  readonly consciousnessCheckPassed?: boolean;
}

/**
 * Read the recorded results, including a later passed check. This checks
 * MekStation's replay contract under "A skipped pilot recovers during
 * shooting". It does not decide when the engine should roll for wake-up.
 */
function noteCasualty(out: Map<string, Casualty>, e: IGameEvent): void {
  if (e.type === Event.UnitDestroyed) {
    out.set((e.payload as { unitId: string }).unitId, 'destroyed');
    return;
  }
  if (e.type !== Event.PilotHit) return;
  const hit = e.payload as IPilotHitFacts;
  if (out.get(hit.unitId) === 'destroyed') return;
  if (hit.totalWounds >= PILOT_DEATH_WOUND_THRESHOLD)
    out.set(hit.unitId, 'destroyed');
  else if (hit.consciousnessCheckRequired) {
    if (hit.consciousnessCheckPassed === true) out.delete(hit.unitId);
    else out.set(hit.unitId, 'unconscious');
  }
}

export function casualtiesIn(
  events: readonly IGameEvent[],
): Map<string, Casualty> {
  const out = new Map<string, Casualty>();
  for (const e of events) noteCasualty(out, e);
  return out;
}

export interface IWindow {
  readonly phase: Phase;
  readonly from: Phase;
  readonly turn: number;
  /** Index of the PhaseChanged event that opened the window. */
  readonly openIndex: number;
  readonly events: readonly IGameEvent[];
  readonly closed: boolean;
}

/** Splits the log at each phase entry. Events before the first are dropped. */
export function windowsOf(events: readonly IGameEvent[]): IWindow[] {
  const windows: {
    phase: Phase;
    from: Phase;
    turn: number;
    openIndex: number;
    events: IGameEvent[];
    closed: boolean;
  }[] = [];
  events.forEach((e, i) => {
    if (e.type === Event.PhaseChanged) {
      const last = windows.at(-1);
      if (last) last.closed = true;
      const { toPhase, fromPhase } = e.payload as IPhaseChangedPayload;
      windows.push({
        phase: toPhase,
        from: fromPhase,
        turn: e.turn,
        openIndex: i,
        events: [],
        closed: false,
      });
    } else windows.at(-1)?.events.push(e);
  });
  return windows;
}

function interleave(leading: string[], replying: string[]): string[] {
  const order: string[] = [];
  for (let i = 0; i < leading.length || i < replying.length; i++) {
    if (i < leading.length) order.push(leading[i]);
    if (i < replying.length) order.push(replying[i]);
  }
  return order;
}

/**
 * The spec's order for a window, from facts at its entry: every unit that
 * is neither destroyed nor unconscious (and, for melee, stands next to an
 * enemy that is still on the field), the first side's units first, one
 * activation per side in roster order, surplus last.
 */
export function expectedOpeningOrder(
  session: IGameSession,
  window: IWindow,
): string[] | string {
  const first = session.currentState.firstMover;
  if (!first) return 'action window without a recorded first side';
  const out = casualtiesIn(session.events.slice(0, window.openIndex + 1));
  const { units } = session.currentState;
  const onField = (id: string) => out.get(id) !== 'destroyed';
  const hasAdjacentEnemy = (id: string) =>
    session.units.some(
      ({ id: other }) =>
        units[other].side !== units[id].side &&
        onField(other) &&
        hexDistance(units[id].position, units[other].position) === 1,
    );
  const acting = session.units
    .map(({ id }) => id)
    .filter(
      (id) =>
        !out.has(id) &&
        (window.phase !== Phase.PhysicalAttack || hasAdjacentEnemy(id)),
    );
  return interleave(
    acting.filter((id) => units[id].side === first),
    acting.filter((id) => units[id].side !== first),
  );
}

function sameCasualties(a: Map<string, Casualty>, b: Map<string, Casualty>) {
  return isDeepStrictEqual([...a].sort(), [...b].sort());
}

/** Scheduler against the predicted order, slot by slot. */
export function windowOrderFailure(s: IGameSession): string | null {
  const { phase } = s.currentState;
  const active = getActivePhaseUnitId(s);
  if (!ACTION_PHASES.has(phase))
    return active === null ? null : `active ${active} outside a window`;
  const window = windowsOf(s.events).at(-1);
  if (!window || window.phase !== phase)
    return `current window does not match phase ${phase}`;
  if (phase === Phase.PhysicalAttack && window.from === Phase.Movement)
    return 'early physical window is outside the model bounds';
  const expected = expectedOpeningOrder(s, window);
  if (typeof expected === 'string') return expected;
  const lockers = window.events
    .filter((e) => SLOT_EVENTS.has(e.type))
    .map((e) => e.actorId ?? '');
  if (lockers.some((id, i) => expected[i] !== id))
    return `slots ${lockers.join(',')} are not a prefix of the opening order ${expected.join(',')}`;
  const order = getPhaseActivationOrder(s);
  if (!window.events.some((e) => RESOLUTION_EVENTS.has(e.type))) {
    const atOpen = casualtiesIn(s.events.slice(0, window.openIndex + 1));
    if (!sameCasualties(atOpen, casualtiesIn(s.events)))
      return 'casualties changed before the window resolved';
    if (!isDeepStrictEqual(order, expected))
      return `order ${order.join(',')} differs from the opening order ${expected.join(',')}`;
    const next = expected[lockers.length] ?? null;
    return active === next ? null : `active ${active}, expected ${next}`;
  }
  if (lockers.length !== expected.length)
    return `resolution began with ${lockers.length} of ${expected.length} slots taken`;
  if (active !== null || !canAdvancePhase(s))
    return `resolved window reopened an activation for ${active}`;
  const out = casualtiesIn(s.events);
  const stray = order.filter((id) => !lockers.includes(id) || out.has(id));
  return stray.length === 0
    ? null
    : `closed window still orders ${stray.join(',')}`;
}

/** The folded flags agree with the log, and the model stays in bounds. */
export function foldCasualtyFailure(s: IGameSession): string | null {
  const out = casualtiesIn(s.events);
  for (const [id, u] of Object.entries(s.currentState.units)) {
    if (u.shutdown || u.hasEjected || u.hasRetreated || u.isWithdrawing)
      return `${id} left the model bounds`;
    const casualty = out.get(id);
    if (Boolean(u.destroyed) !== (casualty === 'destroyed'))
      return `${id} destroyed=${String(u.destroyed)} but the log says ${casualty ?? 'active'}`;
    if (casualty !== 'destroyed' && u.pilotConscious !== !casualty)
      return `${id} pilotConscious=${String(u.pilotConscious)} but the log says ${casualty ?? 'active'}`;
  }
  return null;
}

/** No casualty issues a command, and nothing targets a destroyed unit. */
export function casualtyActedFailure(s: IGameSession): string | null {
  const out = new Map<string, Casualty>();
  for (const e of s.events) {
    if (UNIT_COMMANDS.has(e.type) && e.actorId && out.has(e.actorId))
      return `${e.type} by ${out.get(e.actorId)} ${e.actorId} at ${e.sequence}`;
    if (
      e.type === Event.AttackDeclared ||
      e.type === Event.PhysicalAttackDeclared
    ) {
      const { targetId } = e.payload as { targetId: string };
      if (out.get(targetId) === 'destroyed')
        return `${e.type} at destroyed ${targetId} at ${e.sequence}`;
    }
    noteCasualty(out, e);
  }
  return null;
}

interface IShotFacts {
  readonly attackerId: string;
  readonly weaponId?: string;
  readonly weaponAttacks?: readonly { readonly weaponId: string }[];
}

/**
 * Each declaration resolves exactly once: never twice, never left behind
 * when its window closes, and each shot draws ammunition at most once.
 */
export function resolutionFailure(s: IGameSession): string | null {
  for (const w of windowsOf(s.events)) {
    const of = (type: Event) =>
      w.events
        .filter((e) => e.type === type)
        .map((e) => e.payload as IShotFacts);
    const shots = of(Event.AttackResolved).map(
      (p) => `${p.attackerId}:${p.weaponId}`,
    );
    const ammo = w.events
      .filter((e) => e.type === Event.AmmoConsumed)
      .map((e) => (e.payload as { unitId: string }).unitId);
    const melee = of(Event.PhysicalAttackResolved).map((p) => p.attackerId);
    for (const [what, list] of [
      ['shot', shots],
      ['ammunition draw', ammo],
      ['melee resolution', melee],
    ] as const)
      if (new Set(list).size !== list.length)
        return `repeated ${what} in turn ${w.turn} ${w.phase}: ${list.join(',')}`;
    if (!w.closed) continue;
    const invalid = of(Event.AttackInvalid);
    for (const declared of of(Event.AttackDeclared))
      for (const { weaponId } of declared.weaponAttacks ?? []) {
        const key = `${declared.attackerId}:${weaponId}`;
        const voided = invalid.some(
          (p) =>
            p.attackerId === declared.attackerId &&
            (p.weaponId === undefined || p.weaponId === weaponId),
        );
        if (!shots.includes(key) && !voided)
          return `${key} left ${w.phase} of turn ${w.turn} unresolved`;
      }
    for (const { attackerId } of of(Event.PhysicalAttackDeclared))
      if (!melee.includes(attackerId))
        return `${attackerId}'s melee left turn ${w.turn} unresolved`;
  }
  return null;
}

/** Every oracle at one session, first failure wins. */
export function oracleFailure(s: IGameSession): string | null {
  return (
    foldCasualtyFailure(s) ??
    windowOrderFailure(s) ??
    casualtyActedFailure(s) ??
    resolutionFailure(s)
  );
}
