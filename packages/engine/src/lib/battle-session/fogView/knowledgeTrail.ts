/**
 * What each side knows, for somebody who reads the whole record as it grows.
 * The knowledge after every event is kept, because a revealed order is put in
 * its recorded place: the fold then goes on from the last unchanged event.
 */
import type {
  GameSide,
  IGameCreatedPayload,
  IGameEvent,
  IGameState,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { applyEvent, createInitialGameState } from '@/utils/gameplay/gameState';
import { buildVisibilityState } from '@/utils/gameplay/visibility';

import { findEvents } from './finds';
import { FoldedGrid } from './foldedGrid';
import { knowledgeAfter, NO_KNOWLEDGE, type FogKnowledge } from './knowledge';

interface IStep {
  readonly eventId: string;
  readonly state: IGameState;
  readonly knowledge: FogKnowledge;
}

/** What changes most often about a unit and has no part in who sees it. */
const NO_PART_IN_SIGHT: ReadonlySet<string> = new Set<keyof IUnitGameState>([
  'armor',
  'componentDamage',
  'damageThisPhase',
  'destroyedLocations',
  'heat',
  'hexesMovedThisTurn',
  'lockState',
  'movementThisTurn',
  'pendingPSRs',
  'startingInternalStructure',
  'structure',
  'weaponsFiredThisTurn',
]);

function sameForSight(before: IUnitGameState, after: IUnitGameState): boolean {
  if (before === after) return true;
  const was = before as unknown as Readonly<Record<string, unknown>>;
  const is = after as unknown as Readonly<Record<string, unknown>>;
  return [...new Set([...Object.keys(was), ...Object.keys(is)])].every(
    (key) => was[key] === is[key] || NO_PART_IN_SIGHT.has(key),
  );
}

/** Whether nobody can have learned anything from `event`. */
function teachesNothing(
  event: IGameEvent,
  before: IGameState,
  after: IGameState,
): boolean {
  if (
    event.type === GameEventType.PhaseChanged ||
    event.type === GameEventType.UnitRevealed ||
    before.turn !== after.turn ||
    before.terrainOverrides !== after.terrainOverrides
  )
    return false;
  if (before.units === after.units) return true;
  const units = Object.entries(after.units);
  return (
    units.length === Object.keys(before.units).length &&
    units.every(([id, unit]) => {
      const was = before.units[id];
      return was !== undefined && sameForSight(was, unit);
    })
  );
}

export class KnowledgeTrail {
  private steps: readonly IStep[] = [];
  private readonly grid = new FoldedGrid();
  private opening: IGameCreatedPayload | null = null;

  /** What each side knows after `events`, the record from its opening on. */
  public after(events: readonly IGameEvent[]): FogKnowledge {
    const [first] = events;
    if (first?.type !== GameEventType.GameCreated) return NO_KNOWLEDGE;
    const opening = first.payload as IGameCreatedPayload;
    const { config, units } = opening;
    this.opening = opening;
    const changed = this.steps.findIndex(
      ({ eventId }, index) => events[index]?.id !== eventId,
    );
    const steps = this.steps.slice(0, changed === -1 ? undefined : changed);
    let state = steps.at(-1)?.state ?? createInitialGameState(first.gameId);
    let knowledge = steps.at(-1)?.knowledge ?? NO_KNOWLEDGE;
    for (const event of events.slice(steps.length)) {
      const before = state;
      state = applyEvent(before, event);
      if (!teachesNothing(event, before, state)) {
        const sight = buildVisibilityState(state, {
          grid: this.grid.at(opening, state),
          optionalRules: config.optionalRules,
          rosterUnits: units,
        });
        knowledge = knowledgeAfter(knowledge, event, sight, config.fogDetail);
      }
      steps.push({ eventId: event.id, state, knowledge });
    }
    this.steps = steps;
    return knowledge;
  }

  /**
   * `shown`, events of the finished `record`, each followed by what `side`
   * found with it.
   */
  public withFinds(
    shown: readonly IGameEvent[],
    record: readonly IGameEvent[],
    side: GameSide,
  ): readonly IGameEvent[] {
    this.after(record);
    const found = new Map(
      record.map((event, index) => {
        const known = (at: number) => this.steps[at]?.knowledge[side] ?? {};
        return [event.id, findEvents(event, known(index - 1), known(index))];
      }),
    );
    return shown.flatMap((event) => [event, ...(found.get(event.id) ?? [])]);
  }

  /** The board as it was in one of `turns()`. */
  public boardIn(state: IGameState): IHexGrid {
    if (!this.opening) throw new Error('No battle was followed yet');
    return this.grid.at(this.opening, state);
  }

  /** The battle at its opening and at the end of each turn, the last one so far. */
  public turns(): readonly IGameState[] {
    const states = this.steps.map(({ state }) => state);
    return states.filter(
      ({ turn }, index) => index === 0 || turn !== states[index + 1]?.turn,
    );
  }
}
