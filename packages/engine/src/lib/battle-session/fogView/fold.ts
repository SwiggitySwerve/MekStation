import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';
/**
 * One audience's view of a battle, folded event by event. Live play, a
 * reconnect and a restart run this same fold over the same record, so they
 * give the same frames.
 */
import type {
  FogAudience,
  FogDetail,
  FogViewChange,
  IFogView,
} from '@/types/gameplay/FogView';
import type { VisibilityState } from '@/utils/gameplay/visibility';

import { GameEventType } from '@/types/gameplay';
import { readBattleOpening } from '@/utils/gameplay/battleOpening';
import { battleSides } from '@/utils/gameplay/battleSides';
import { applyEvent, createInitialGameState } from '@/utils/gameplay/gameState';
import { battleUnit } from '@/utils/gameplay/gameState/reinforcementState';
import { buildVisibilityState } from '@/utils/gameplay/visibility';

import {
  createSealedChoiceReveal,
  declarationActorId,
  isMatchWireSealedDeclaration,
  isSealedChoiceRevealPoint,
} from '../sealedChoices';
import { findEvents } from './finds';
import { FoldedGrid } from './foldedGrid';
import {
  contactsOf,
  knowledgeAfter,
  NO_KNOWLEDGE,
  sideSeesHex,
  type FogKnowledge,
  type SideKnowledge,
} from './knowledge';
import { SeenFlights } from './seenFlights';
import { shownEvent } from './shownEvents';
import {
  buildFogView,
  ownsUnit,
  unknownUnits,
  type IFogEventAudience,
  type IFogViewSource,
} from './stateView';
import { ViewCopy, withoutUnknownUnits } from './viewCopy';
import { viewChanges } from './viewPatch';

/** What one recorded event brings an audience. Nothing at all: no frame. */
export interface IFogViewFrame {
  readonly changes: readonly FogViewChange[];
  readonly events: readonly IGameEvent[];
}

export interface IFogFoldOptions {
  readonly gameId: string;
  readonly audience: FogAudience;
}

interface IHeldEvent {
  readonly event: IGameEvent;
  readonly held: boolean;
}

const inSight = (contacts: SideKnowledge): ReadonlySet<string> =>
  new Set(
    Object.entries(contacts).flatMap(([id, { seen }]) => (seen ? [id] : [])),
  );

export class FogViewFold {
  private readonly log: IGameEvent[] = [];
  private readonly grid = new FoldedGrid();
  private opening: IGameCreatedPayload | null = null;
  private createdAt = '';
  /** The state right before the first order still held back. */
  private base: IGameState;
  private tail: readonly IHeldEvent[] = [];
  private state: IGameState;
  private knowledge: FogKnowledge = NO_KNOWLEDGE;
  private readonly copy = new ViewCopy();
  private readonly flights = new SeenFlights();
  private view: IFogView | null = null;
  private shown = 0;
  private lastTold: readonly IGameEvent[] = [];
  /** What was in sight before the exits now being recorded, one after another. */
  private beforeExits: SideKnowledge | null = null;

  public constructor(private readonly options: IFogFoldOptions) {
    this.state = createInitialGameState(options.gameId);
    this.base = this.state;
  }

  /** The whole view so far, or null before the opening. */
  public current(): IFogView | null {
    return this.view;
  }

  /**
   * The recorded events, whole, that the last call of `next` told something
   * of. For the server alone: they hold what this audience is not told.
   */
  public told(): readonly IGameEvent[] {
    return this.lastTold;
  }

  /** A unit of another side with no more of its flight than was seen. */
  public flightInSight(unit: IUnitGameState): IUnitGameState {
    return this.flights.cut(unit);
  }

  /** Folds the next recorded event. Null: this audience gets no frame. */
  public next(event: IGameEvent): IFogViewFrame | null {
    this.log.push(event);
    this.lastTold = [];
    if (event.type === GameEventType.GameCreated) {
      this.opening = readBattleOpening(event.payload as IGameCreatedPayload);
      this.createdAt = event.timestamp;
    }
    const before = contactsOf(this.knowledge, this.options.audience);
    // Exits recorded together happen at once: a squad clinging to a fleeing
    // 'Mech, or a side's last unit, takes its own sight along with it.
    const leaving = event.type === GameEventType.UnitRetreated;
    const sawLeaving = leaving ? (this.beforeExits ?? before) : before;
    this.beforeExits = leaving ? sawLeaving : null;
    const released = this.fold(event);
    if (!this.opening) return null;
    this.knowledge = knowledgeAfter(
      this.knowledge,
      event,
      this.visibility(this.opening),
      this.opening.config.fogDetail,
      this.options.audience !== 'watcher',
    );
    const source = this.source(this.opening);
    const audience = this.eventAudience(source, inSight(sawLeaving));
    this.flights.after(this.state.units, audience);
    const view = buildFogView(source, this.copy);
    const changes = viewChanges(this.view ?? {}, view);
    this.view = view;
    const unknown = unknownUnits(source);
    const told: IGameEvent[] = [];
    const events = released.flatMap((item) => {
      const visible = shownEvent(item, audience);
      if (!visible) return [];
      told.push(item);
      const clean = withoutUnknownUnits(visible, unknown);
      return [this.numbered(clean)];
    });
    this.lastTold = told;
    // Watchers find nothing: they are told what every side knows.
    if (this.options.audience !== 'watcher')
      for (const find of findEvents(event, before, source.contacts))
        events.push(this.numbered(find));
    return changes.length || events.length ? { changes, events } : null;
  }

  /**
   * Numbers and names count what this audience is shown. The recorded ones
   * would count what it is not.
   */
  private numbered(event: IGameEvent): IGameEvent {
    const sequence = this.shown++;
    const { visibility: _visibility, ...rest } = event;
    return {
      ...rest,
      sequence,
      id: `${this.options.gameId}:shown:${sequence}`,
    };
  }

  /** Applies `event` and returns the events that became open with it. */
  private fold(event: IGameEvent): readonly IGameEvent[] {
    if (this.isOwnOrOpen(event)) {
      this.state = applyEvent(this.state, event);
      if (this.tail.length === 0) this.base = this.state;
      else this.tail = [...this.tail, { event, held: false }];
    } else {
      this.tail = [...this.tail, { event, held: true }];
    }
    const opens =
      isSealedChoiceRevealPoint(event) ||
      event.type === GameEventType.MovementInterrupted;
    const open = this.isOwnOrOpen(event) ? [event] : [];
    if (!opens || !this.tail.some(({ held }) => held)) return open;
    return [...this.release(event), ...open];
  }

  /** Opens held orders whose reveal has come, each in its recorded place. */
  private release(event: IGameEvent): readonly IGameEvent[] {
    const revealed = createSealedChoiceReveal(this.log, event.sequence);
    const released: IGameEvent[] = [];
    const tail = this.tail.map((item) => {
      if (!item.held || !revealed(item.event, () => true)) return item;
      released.push(item.event);
      return { ...item, held: false };
    });
    if (released.length === 0) return released;
    const firstHeld = tail.findIndex(({ held }) => held);
    const settled = firstHeld === -1 ? tail.length : firstHeld;
    let state = this.base;
    tail.forEach((item, index) => {
      if (!item.held) state = applyEvent(state, item.event);
      if (index === settled - 1) this.base = state;
    });
    this.state = state;
    this.tail = tail.slice(settled);
    return released;
  }

  private isOwnOrOpen(event: IGameEvent): boolean {
    if (!isMatchWireSealedDeclaration(event)) return true;
    const actor = declarationActorId(event);
    const unit = actor === null ? undefined : this.state.units[actor];
    return unit !== undefined && ownsUnit(this.options.audience, unit);
  }

  private visibility(opening: IGameCreatedPayload): VisibilityState {
    return buildVisibilityState(this.state, {
      grid: this.grid.at(opening, this.state),
      optionalRules: opening.config.optionalRules,
      rosterUnits: opening.units ?? [],
    });
  }

  private source(opening: IGameCreatedPayload): IFogViewSource {
    const { audience } = this.options;
    const { config } = opening;
    return {
      opening,
      session: {
        config,
        createdAt: this.createdAt,
        units: opening.units ?? [],
        currentState: this.state,
        events: this.log,
      },
      audience,
      contacts: contactsOf(this.knowledge, audience),
      flightInSight: (unit) => this.flightInSight(unit),
    };
  }

  private eventAudience(
    { audience, contacts, opening }: IFogViewSource,
    before: ReadonlySet<string>,
  ): IFogEventAudience {
    const { units } = this.state;
    const owns = (id: string): boolean => {
      const unit = battleUnit(this.state, id);
      return unit !== undefined && ownsUnit(audience, unit);
    };
    const detail = (id: string): FogDetail | null =>
      owns(id) ? 'exact' : (contacts[id]?.detail ?? null);
    return {
      audience,
      sides: battleSides(units),
      owns,
      detail,
      sees: (id) => owns(id) || contacts[id]?.seen === true,
      saw: (id) => owns(id) || before.has(id),
      seesHex: (id, hex) => {
        if (owns(id)) return true;
        const unit = units[id];
        if (!unit) return false;
        const state = this.visibility(opening);
        // Watchers see a unit where every other side does.
        return battleSides(units)
          .filter((side) =>
            audience === 'watcher' ? side !== unit.side : side === audience,
          )
          .every((side) => sideSeesHex(side, id, hex, state));
      },
    };
  }
}
