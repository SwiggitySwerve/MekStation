/**
 * What one side learned after a point of the battle, for a game master who
 * wants to go back to it. The view of that moment comes back by itself, because
 * it is folded from the record that is left; what the players remember does not
 * go away, so the game master is told of it first.
 */
import type {
  IArrivalHexChosenPayload,
  IGameEvent,
  IGameState,
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
  IHexCoordinate,
  IMinefieldChangedPayload,
  ITunnelExitChosenPayload,
  IUnitArrivedPayload,
  IUnitCameUpPayload,
  IUnitOrderGivenPayload,
  IUnitRevealedPayload,
} from '@/types/gameplay';
import type {
  ILearnedSecret,
  ILearnedUnit,
  ISideLearned,
} from '@/types/gameplay/FogRewind';
import type {
  FogAudience,
  FogDetail,
  IFogContact,
} from '@/types/gameplay/FogView';

import { GameEventType, type GameSide } from '@/types/gameplay';
import {
  DEMOLITION_CHARGE_ID,
  isDemolitionOrder,
} from '@/utils/gameplay/demolitionState';
import { applyEvent, createInitialGameState } from '@/utils/gameplay/gameState';
import { battleUnit } from '@/utils/gameplay/gameState/reinforcementState';
import { coordToKey, hexEquals } from '@/utils/gameplay/hexMath';

import {
  declarationActorId,
  isMatchWireSealedDeclaration,
  isSecretFireMission,
} from '../sealedChoices';
import { FogViewFold } from './fold';

type Contacts = Readonly<Record<string, IFogContact>>;

const given = ({ sequence, turn, phase }: IGameEvent) => ({
  sequence,
  turn,
  phase,
});

const contactsIn = (fold: FogViewFold): Contacts =>
  (fold.current()?.state.fogView as { contacts: Contacts } | undefined)
    ?.contacts ?? {};

const fieldsIn = (fold: FogViewFold): readonly string[] =>
  Object.keys(fold.current()?.state.minefields ?? {});

/** What a shell in the air is known by, from its order to where it lands. */
const shell = (attackerId: string, weaponId: string, turn: number): string =>
  `${turn}:${attackerId}:${weaponId}`;

/**
 * The secrets of the others that are open at the point: given or laid by then,
 * and not told to the side.
 */
class SecretsAtPoint {
  private state: IGameState;
  private readonly shells = new Map<string, ILearnedSecret>();
  private readonly charges = new Map<string, ILearnedSecret>();
  private readonly arrivals = new Map<string, ILearnedSecret>();
  private readonly fields = new Map<string, ILearnedSecret>();

  public constructor(
    gameId: string,
    private readonly side: GameSide,
  ) {
    this.state = createInitialGameState(gameId);
  }

  /** Takes in the next event up to the point. */
  public record(event: IGameEvent): void {
    const { type, payload } = event;
    const before = this.state;
    this.state = applyEvent(this.state, event);
    if (type === GameEventType.MinefieldChanged)
      this.recordFields(before, event);
    if (type === GameEventType.HexAttackResolved)
      this.forgetBlast(payload as IHexAttackResolvedPayload);
    const unitId = declarationActorId(event);
    const unit = unitId === null ? undefined : battleUnit(before, unitId);
    if (!unitId || !unit || unit.side === this.side) return;
    if (
      type === GameEventType.HexAttackDeclared &&
      isSecretFireMission(event)
    ) {
      const { hex, weaponAttacks } = payload as IHexAttackDeclaredPayload;
      for (const { weaponId } of weaponAttacks)
        this.shells.set(shell(unitId, weaponId, event.turn), {
          kind: 'artillery',
          unitId,
          hex,
          given: given(event),
        });
    }
    if (type === GameEventType.ArrivalHexChosen) {
      const { hex } = payload as IArrivalHexChosenPayload;
      if (hex)
        this.arrivals.set(unitId, {
          kind: 'arrival',
          unitId,
          hex,
          given: given(event),
        });
      else this.arrivals.delete(unitId);
    }
    if (type === GameEventType.TunnelExitChosen)
      this.arrivals.set(unitId, {
        kind: 'arrival',
        unitId,
        hex: (payload as ITunnelExitChosenPayload).exit,
        given: given(event),
      });
    // A unit may go in again, so the order it carried out is over.
    if (type === GameEventType.UnitCameUp) this.arrivals.delete(unitId);
    if (
      type === GameEventType.UnitOrderGiven &&
      isDemolitionOrder((payload as IUnitOrderGivenPayload).order)
    ) {
      const key = coordToKey(unit.position);
      // The first order in a hex began the work that the blast gives away.
      if (
        (payload as IUnitOrderGivenPayload).order !== 'detonate-charges' &&
        !this.charges.has(key)
      )
        this.charges.set(key, {
          kind: 'charges',
          unitId,
          hex: unit.position,
          given: given(event),
        });
    }
  }

  /** What `event`, told to the side after the point, gives away, if anything. */
  public givenAwayBy(event: IGameEvent): ILearnedSecret | undefined {
    if (event.type === GameEventType.HexAttackResolved) {
      const { attackerId, weaponId, firedTurn, hex } =
        event.payload as IHexAttackResolvedPayload;
      if (weaponId === DEMOLITION_CHARGE_ID)
        return this.charges.get(coordToKey(hex));
      return firedTurn === undefined
        ? undefined
        : this.shells.get(shell(attackerId, weaponId, firedTurn));
    }
    if (
      event.type === GameEventType.UnitArrived ||
      event.type === GameEventType.UnitCameUp
    ) {
      const { unitId, position } = event.payload as
        | IUnitArrivedPayload
        | IUnitCameUpPayload;
      const order = this.arrivals.get(unitId);
      return order?.hex && hexEquals(order.hex, position) ? order : undefined;
    }
    return undefined;
  }

  /** The hidden field in the hex, if one lay there at the point. */
  public fieldIn(key: string): ILearnedSecret | undefined {
    const field = this.state.minefields?.[key];
    if (!field) return undefined;
    const [q, r] = key.split(',').map(Number);
    const hex: IHexCoordinate = { q: q!, r: r! };
    return this.fields.get(key) ?? { kind: 'minefield', hex };
  }

  /** Remembers which event laid a field that the opening does not have. */
  private recordFields(before: IGameState, event: IGameEvent): void {
    const { hex } = event.payload as IMinefieldChangedPayload;
    if (!hex) return;
    const key = coordToKey(hex);
    if (!this.state.minefields?.[key]) this.fields.delete(key);
    else if (!before.minefields?.[key])
      this.fields.set(key, { kind: 'minefield', hex, given: given(event) });
  }

  /** A blast up to the point was seen by all, unless more charges lie there. */
  private forgetBlast({ weaponId, hex }: IHexAttackResolvedPayload): void {
    if (weaponId !== DEMOLITION_CHARGE_ID) return;
    const more = this.state.demolitionCharges?.some((charge) =>
      hexEquals(charge.hex, hex),
    );
    if (!more) this.charges.delete(coordToKey(hex));
  }
}

/** The hex a sealed order names, if it names one. */
function hexOf({ payload }: IGameEvent): IHexCoordinate | undefined {
  const { hex, to } = payload as unknown as {
    readonly hex?: IHexCoordinate;
    readonly to?: IHexCoordinate;
  };
  return hex ?? to;
}

/** What the side has learned since the point, taken in event by event. */
class LearnedSince {
  private readonly units = new Map<string, FogDetail>();
  private readonly secrets = new Set<ILearnedSecret>();
  private readonly fields = new Set<string>();
  private readonly knownFields: ReadonlySet<string>;

  public constructor(
    private readonly point: number,
    private readonly then: Contacts,
    private readonly open: SecretsAtPoint,
    fold: FogViewFold,
  ) {
    this.knownFields = new Set(fieldsIn(fold));
  }

  /** Takes in `event`, which `fold` has just told the side of. */
  public record(event: IGameEvent, fold: FogViewFold): void {
    for (const [id, { seen, detail }] of Object.entries(contactsIn(fold))) {
      const before = this.then[id];
      const placed = seen || this.names(event, id);
      if (!before || before.detail !== detail || (placed && !before.seen))
        this.units.set(id, detail);
    }
    for (const told of fold.told()) this.recordTold(told);
    if (event.type === GameEventType.MinefieldChanged)
      for (const key of fieldsIn(fold)) this.recordField(key);
  }

  /** The findings, units and secrets in the order they were learned. */
  public of(side: GameSide): ISideLearned {
    const units: ILearnedUnit[] = [...this.units].map(([unitId, now]) => ({
      unitId,
      then: this.then[unitId]?.detail ?? null,
      now,
    }));
    return { side, units, secrets: [...this.secrets] };
  }

  /** Whether the game master said with this event where the unit is. */
  private names(event: IGameEvent, unitId: string): boolean {
    return (
      event.type === GameEventType.UnitRevealed &&
      (event.payload as IUnitRevealedPayload).unitId === unitId
    );
  }

  /** Takes in one whole event the side was told something of. */
  private recordTold(told: IGameEvent): void {
    const { type } = told;
    // An order this side was told of only now, though it was given by then.
    if (told.sequence <= this.point) {
      const unitId = declarationActorId(told);
      if (
        !isMatchWireSealedDeclaration(told) ||
        // The order it cut short is told with it.
        type === GameEventType.MovementInterrupted ||
        unitId === null
      )
        return;
      const hex = hexOf(told);
      this.secrets.add({
        kind: 'order',
        unitId,
        ...(hex ? { hex } : {}),
        given: given(told),
      });
      return;
    }
    const secret = this.open.givenAwayBy(told);
    if (secret) this.secrets.add(secret);
    if (told.type !== GameEventType.MinefieldChanged) return;
    const { hex } = told.payload as IMinefieldChangedPayload;
    if (hex) this.recordField(coordToKey(hex));
  }

  private recordField(key: string): void {
    if (this.knownFields.has(key) || this.fields.has(key)) return;
    const field = this.open.fieldIn(key);
    if (!field) return;
    this.fields.add(key);
    this.secrets.add(field);
  }
}

/** One audience's whole stream, and what a side in it learned after a point. */
export interface IFoldedKnowledge {
  /** How many frames the audience got up to each event, in recorded order. */
  readonly frames: readonly number[];
  /** Absent for watchers, who play for nobody. */
  readonly learned?: ISideLearned;
}

/**
 * Folds the record for `audience` and compares what it knew after the event
 * numbered `point` with everything it was told later. Yields after each event,
 * so that a server can answer others in between.
 */
export function* foldKnowledge(
  audience: FogAudience,
  events: readonly IGameEvent[],
  point: number,
): Generator<undefined, IFoldedKnowledge> {
  const gameId = events[0]?.gameId ?? '';
  const fold = new FogViewFold({ gameId, audience });
  const side = audience === 'watcher' ? null : audience;
  const open = side && new SecretsAtPoint(gameId, side);
  const frames: number[] = [];
  let since: LearnedSince | null = null;
  for (const event of events) {
    if (open && !since && event.sequence > point)
      since = new LearnedSince(point, contactsIn(fold), open, fold);
    const frame = fold.next(event);
    frames.push((frames.at(-1) ?? 0) + (frame ? 1 : 0));
    if (since) since.record(event, fold);
    else open?.record(event);
    yield undefined;
  }
  return {
    frames,
    ...(side
      ? { learned: since?.of(side) ?? { side, units: [], secrets: [] } }
      : {}),
  };
}
