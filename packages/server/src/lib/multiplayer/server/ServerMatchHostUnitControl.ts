/**
 * Unit control while a player is away, in a co-op mission and in a hosted
 * match between players.
 *
 * Nobody loses for being away. In a hosted match the battle waits until the
 * player is back or until it is decided who plays for them meanwhile
 * (`ServerMatchHostAway`): a teammate or the computer. The battle also waits
 * for a game master who holds no side. In a co-op mission a teammate takes
 * over when the reconnect time is over: the host, who need not wait for it, or
 * the longest-connected teammate.
 *
 * Either way the owner gets the units back at the start of the next phase
 * after returning. Each change is a `UnitControlChanged` event, so a restarted
 * server and a replay both know who commanded what.
 */
import { createHash } from 'node:crypto';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IGameSession,
  IUnitControlChangedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { findSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { battleSidesOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import {
  fieldCommands,
  matchUnitOwners,
  missionSlotId,
  ownedCommands,
  type ICommandedUnit,
  type UnitOwners,
} from '@/lib/multiplayer/unitCommand';
import {
  COMPUTER_CONTROLLER,
  GameStatus,
} from '@/types/gameplay/GameSessionInterfaces';
import { isPlayingSeat, type IMatchSeat } from '@/types/multiplayer/Lobby';
import { createUnitControlChangedEvent } from '@/utils/gameplay/gameEvents/unitControl';
import { battleUnits } from '@/utils/gameplay/gameState/reinforcementState';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import { logger } from '@/utils/logger';

import type { IServerMatchHostIntentContext } from './ServerMatchHostIntent';

import { acceptedHead } from './CoopOpponentDriver';
import { decideCommandBatch } from './ServerMatchHostDecision';
import { commitJournalAuthorityCommand } from './ServerMatchHostJournalAuthority';

/** Intent ids with this prefix belong to the server; clients may not use it. */
export const UNIT_CONTROL_INTENT_PREFIX = 'coop-control:';

interface ISeatOnSide {
  readonly slotId: string;
  readonly side: string | undefined;
}

/** The seats of every player, each with the side it fights on. */
function seatsOfPlayers(
  seats: readonly IMatchSeat[],
  units: readonly { readonly side: string }[],
): ReadonlyMap<string, readonly ISeatOnSide[]> {
  const battleSides = battleSidesOfSeats(seats.filter(isPlayingSeat), units);
  const held = new Map<string, ISeatOnSide[]>();
  for (const { kind, occupant, slotId, side } of seats) {
    if (kind !== 'human' || !occupant) continue;
    const seat = { slotId, side: battleSides.get(side) };
    held.set(occupant.playerId, [...(held.get(occupant.playerId) ?? []), seat]);
  }
  return held;
}

interface ICrew {
  readonly hostPlayerId: string;
  readonly owners: UnitOwners;
  /** Each player's seats; null in a co-op mission, which has none. */
  readonly slots: ReadonlyMap<string, readonly ISeatOnSide[]> | null;
  /** The watcher's seat from which the host leads a hosted match. */
  readonly leaderSlot: string | undefined;
  /** Players who count as away although their page is connected. */
  readonly marked: readonly string[];
}

interface IUnitControlSituation {
  readonly hostPlayerId: string;
  /** The players who brought units to a side, on the field or lost. */
  readonly playersOf: (side: string) => readonly string[];
  readonly commands: readonly ICommandedUnit[];
  /** The players who are here and when each connected. */
  readonly connectedSince: ReadonlyMap<string, number>;
  /** Players of a mission whose reconnect time ran out. */
  readonly lost: ReadonlySet<string>;
  /** True when the battle reached a new phase since the last settlement. */
  readonly newPhase: boolean;
}

/**
 * The teammate who takes over in a mission: the host when they fight there,
 * otherwise the longest-connected player who does. A spectator, a GM without
 * units here, or a player of the other side never qualifies.
 */
function chooseStandIn(
  now: IUnitControlSituation,
  side: string,
): string | undefined {
  const present = now
    .playersOf(side)
    .filter((playerId) => now.connectedSince.has(playerId));
  if (present.includes(now.hostPlayerId)) return now.hostPlayerId;
  return present.sort(
    (a, b) => now.connectedSince.get(a)! - now.connectedSince.get(b)!,
  )[0];
}

/**
 * The control changes due now. A returned owner waits for the next phase so
 * the stand-in's move in progress is not lost, unless the stand-in is gone.
 */
function planUnitControl(
  now: IUnitControlSituation,
): readonly IUnitControlChangedPayload[] {
  return now.commands.flatMap(({ unitId, side, owner, commander }) => {
    const away =
      commander !== COMPUTER_CONTROLLER && !now.connectedSince.has(commander);
    const change = (
      controllerPlayerId: string,
      reason: IUnitControlChangedPayload['reason'],
    ) => [{ unitId, ownerPlayerId: owner, controllerPlayerId, reason }];
    if (
      commander !== owner &&
      now.connectedSince.has(owner) &&
      (away || now.newPhase)
    )
      return change(owner, 'owner-returned');
    if (!away || !now.lost.has(commander)) return [];
    const standIn = chooseStandIn(now, side);
    if (standIn === undefined) return [];
    return change(
      standIn,
      commander === owner ? 'owner-disconnected' : 'controller-disconnected',
    );
  });
}

export interface IUnitControlHost {
  readonly matchId: () => string;
  readonly store: () => IMatchStore;
  readonly session: () => IGameSession;
  readonly connectedSince: () => ReadonlyMap<string, number>;
  readonly context: () => IServerMatchHostIntentContext;
}

export class ServerMatchHostUnitControl {
  /** Null until loaded, and for a match that names no unit owners. */
  private crew: ICrew | null = null;
  /** Only a mission's crew is final; seats and the host can still change. */
  private loaded = false;
  private readonly lost = new Set<string>();
  /** Players who connected since this server opened the match. */
  private readonly seen = new Set<string>();
  /** The phase the last settlement saw; a later phase hands units back. */
  private settledPhase: string | null = null;

  constructor(private readonly host: IUnitControlHost) {}

  /** Reads who owns what. A failed read is retried by the next caller. */
  async load(): Promise<void> {
    if (this.loaded) return;
    try {
      const meta = await this.host.store().getMatchMeta(this.host.matchId());
      const owners = matchUnitOwners(meta, this.host.session().units);
      const owned = Array.from(owners.values()).some((owner) => owner !== null);
      this.crew =
        owned && meta.status === 'active'
          ? {
              hostPlayerId: meta.hostPlayerId,
              owners,
              slots: meta.coopMission
                ? null
                : seatsOfPlayers(meta.seats ?? [], this.host.session().units),
              leaderSlot: findSpectatorSeat(meta.seats ?? [], meta.hostPlayerId)
                ?.slotId,
              marked: meta.away?.marked ?? [],
            }
          : null;
      this.loaded = meta.coopMission !== undefined;
    } catch (cause) {
      logger.warn('[ServerMatchHostUnitControl] crew lookup failed', cause);
    }
  }

  /** Those still on their way as well: the host may choose where they arrive. */
  private units() {
    return battleUnits(this.host.session().currentState);
  }

  /**
   * The units somebody has to be here for. The other sides of a hidden battle
   * may not learn that a player has none left, so there the lost ones count
   * too, while the side still fights: whose turn it is says that much.
   */
  private commands(): readonly ICommandedUnit[] {
    if (!this.crew) return [];
    const { config } = this.host.session();
    const units = this.units();
    if (!config.fogOfWar || !this.waitsWithoutTime())
      return fieldCommands(this.crew.owners, units);
    const fighting = new Set(
      Object.values(units).flatMap((unit) =>
        getUnitOperability(unit).onField ? [unit.side as string] : [],
      ),
    );
    return ownedCommands(this.crew.owners, units).filter(({ side }) =>
      fighting.has(side),
    );
  }

  /** The players who command a unit; the computer is none. */
  private commanders(commands = this.commands()): readonly string[] {
    return Array.from(new Set(commands.map((unit) => unit.commander))).filter(
      (commander) => commander !== COMPUTER_CONTROLLER,
    );
  }

  /** Whether this is a hosted match, which waits without a time. */
  waitsWithoutTime(): boolean {
    return this.crew !== null && this.crew.slots !== null;
  }

  /** Connected players, except those who count as away. */
  private present(): ReadonlyMap<string, number> {
    const connected = new Map(this.host.connectedSince());
    for (const playerId of this.crew?.marked ?? []) connected.delete(playerId);
    return connected;
  }

  /** Whoever brought units to the side, whether or not they still fight. */
  private playersOf = (side: string): readonly string[] => {
    const units = this.units();
    return Array.from(
      new Set(
        Array.from(this.crew?.owners ?? []).flatMap(([unitId, owner]) =>
          owner && units[unitId]?.side === side ? [owner] : [],
        ),
      ),
    );
  };

  /** The mission does not wait for the player any longer. */
  noteLost(playerId: string): void {
    if (!this.host.connectedSince().has(playerId)) this.lost.add(playerId);
  }

  /**
   * Gives every unit that waits in the seat to a teammate or the computer,
   * until its owner is back.
   */
  async handOver(
    slotId: string,
    standIn: string,
  ): Promise<readonly IServerMessage[]> {
    await this.load();
    const ctx = this.host.context();
    const units = this.awaitedCommands().filter((unit) =>
      this.slotsOf(unit).includes(slotId),
    );
    if (units.length === 0 || !this.mayChange(ctx)) return [];
    return this.commitChanges(
      ctx,
      units.map(({ unitId, owner, commander }) => ({
        unitId,
        ownerPlayerId: owner,
        controllerPlayerId: standIn,
        reason:
          standIn === COMPUTER_CONTROLLER
            ? 'given-to-computer'
            : commander === owner
              ? 'owner-disconnected'
              : 'controller-disconnected',
      })),
    );
  }

  private mayChange(ctx: IServerMatchHostIntentContext): boolean {
    return (
      !ctx.closed &&
      !ctx.rollbackBlockReason &&
      this.host.session().currentState.status === GameStatus.Active
    );
  }

  noteReturned(playerId: string): void {
    this.lost.delete(playerId);
    this.seen.add(playerId);
  }

  /** Whether the player connected since this server opened the match. */
  hasBeenHere(playerId: string): boolean {
    return this.seen.has(playerId);
  }

  /**
   * No reconnect time runs for the player: a teammate stands in where there
   * is one, and otherwise the battle waits until they return.
   */
  waitWithoutTime(playerId: string): void {
    this.lost.add(playerId);
  }

  /**
   * A player with no unit left on the field does not hold up the battle,
   * except where that would tell of it (`commands`); a game master of a hosted
   * match does.
   */
  battleNeeds(playerId: string): boolean {
    return (
      !this.crew ||
      this.commanders().includes(playerId) ||
      (this.crew.leaderSlot !== undefined &&
        playerId === this.crew.hostPlayerId)
    );
  }

  /** Whether every commander is here; null when the crew is unknown. */
  crewConnected(): boolean | null {
    if (!this.crew) return null;
    const present = this.present();
    return this.commanders().every((playerId) => present.has(playerId));
  }

  /**
   * Whether the computer alone plays now: every player is out of the battle or
   * has it stand in for them.
   */
  onlyComputersFight(): boolean {
    return (
      this.crew !== null &&
      this.commanders(fieldCommands(this.crew.owners, this.units())).length ===
        0
    );
  }

  /** The units whose commander is awaited without a time. */
  private awaitedCommands(): readonly ICommandedUnit[] {
    if (this.host.session().currentState.status !== GameStatus.Active)
      return [];
    const present = this.present();
    return this.commands().filter(
      ({ commander }) =>
        commander !== COMPUTER_CONTROLLER &&
        !present.has(commander) &&
        (this.waitsWithoutTime() || this.lost.has(commander)),
    );
  }

  /** The player's seats on one side of the battle. */
  private slotsOn(side: string, playerId: string): readonly string[] {
    return (this.crew?.slots?.get(playerId) ?? []).flatMap((seat) =>
      seat.side === side ? [seat.slotId] : [],
    );
  }

  /**
   * The seats a pause names for a unit. A stand-in who has no seat there any
   * more is named by the seat of the unit's owner.
   */
  private slotsOf({
    commander,
    owner,
    side,
  }: ICommandedUnit): readonly string[] {
    const own = this.slotsOn(side, commander);
    if (own.length > 0) return own;
    const owners = this.slotsOn(side, owner);
    return owners.length > 0 ? owners : [missionSlotId(commander)];
  }

  /** Every seat the battle waits for without a time. */
  unattendedSlots(): readonly string[] {
    const { leaderSlot, hostPlayerId } = this.crew ?? {};
    const leaderAwaited =
      leaderSlot !== undefined &&
      hostPlayerId !== undefined &&
      this.waitsWithoutTime() &&
      this.host.session().currentState.status === GameStatus.Active &&
      !this.host.connectedSince().has(hostPlayerId);
    return Array.from(
      new Set([
        ...(leaderAwaited ? [leaderSlot] : []),
        ...this.awaitedCommands().flatMap((unit) => this.slotsOf(unit)),
      ]),
    );
  }

  /**
   * Commanders of a mission who are away and not given up on; the caller skips
   * those whose reconnect time runs already. Only those who opened the battle
   * (`hasOpened`): the others are waited for without a reconnect time.
   */
  unannouncedAbsentees(
    hasOpened: (playerId: string) => boolean,
  ): readonly string[] {
    const connected = this.host.connectedSince();
    if (this.waitsWithoutTime()) return [];
    return this.commanders().filter(
      (playerId) =>
        !this.lost.has(playerId) &&
        !connected.has(playerId) &&
        hasOpened(playerId),
    );
  }

  /**
   * True when the campaign host deployed here but commands nothing any more,
   * because teammates took over or their units are gone. The battle then no
   * longer waits for them. A GM who never deployed is still waited for.
   */
  battleRunsWithoutHost(): boolean {
    const crew = this.crew;
    return (
      crew !== null &&
      Array.from(crew.owners.values()).includes(crew.hostPlayerId) &&
      !this.commanders().includes(crew.hostPlayerId)
    );
  }

  /** Commit every control change due now. Runs inside the match queue. */
  async settle(): Promise<readonly IServerMessage[]> {
    await this.load();
    const ctx = this.host.context();
    if (!this.crew || !this.mayChange(ctx)) return [];
    const { turn, phase } = this.host.session().currentState;
    const reached = `${turn}|${phase}`;
    const changes = planUnitControl({
      hostPlayerId: this.crew.hostPlayerId,
      playersOf: this.playersOf,
      commands: this.commands(),
      connectedSince: this.present(),
      lost: this.lost,
      newPhase: this.settledPhase !== null && this.settledPhase !== reached,
    });
    if (changes.length === 0) {
      this.settledPhase = reached;
      return [];
    }
    try {
      const messages = await this.commitChanges(ctx, changes);
      if (!messages.some((message) => message.kind === 'Error'))
        this.settledPhase = reached;
      return messages;
    } catch (cause) {
      // The units keep their commander. The next settlement tries again.
      logger.error('[ServerMatchHostUnitControl] change not stored', cause);
      return [];
    }
  }

  private commitChanges(
    ctx: IServerMatchHostIntentContext,
    changes: readonly IUnitControlChangedPayload[],
  ): Promise<readonly IServerMessage[]> {
    return this.commit(ctx, changes, (scratch) => {
      const told = new Set<string>();
      for (const change of changes) {
        const { id, events, currentState, config } = scratch.getSession();
        // One notice for each player, or its number would tell the other sides
        // how many units there are, also of those still on their way.
        const toAll = !told.has(change.ownerPlayerId);
        told.add(change.ownerPlayerId);
        scratch.appendEvent(
          createUnitControlChangedEvent({
            ...change,
            ...(config.fogOfWar && { toAll }),
            gameId: id,
            sequence: events.length,
            turn: currentState.turn,
            phase: currentState.phase,
          }),
        );
      }
    });
  }

  private async commit(
    ctx: IServerMatchHostIntentContext,
    /** What the command is about; names it together with the head. */
    subject: readonly IUnitControlChangedPayload[],
    decide: (scratch: InteractiveSession) => void,
  ): Promise<readonly IServerMessage[]> {
    const digest = createHash('sha256')
      .update(JSON.stringify([ctx.matchId, ...acceptedHead(ctx), subject]))
      .digest('hex');
    const result = await commitJournalAuthorityCommand(
      ctx,
      {
        playerId: 'server:coop-control',
        intentId: `${UNIT_CONTROL_INTENT_PREFIX}${digest}`,
      },
      (deps) => decideCommandBatch(ctx.session, decide, deps),
    );
    return result.messages;
  }
}
