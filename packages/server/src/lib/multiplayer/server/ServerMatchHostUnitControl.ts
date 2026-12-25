/**
 * Unit control when a player loses connection, in a co-op mission and in a
 * hosted match between players.
 *
 * Conceding for one missing player would lose the battle for the whole side.
 * A teammate takes over the missing player's units instead: the host when
 * they fight on that side, who need not wait for the reconnect time, and
 * otherwise the longest-connected teammate. The owner gets them back after
 * reconnecting. Each change is a `UnitControlChanged` event, so a restarted
 * server and a replay both know who commanded what.
 *
 * In a hosted match a side whose last player is gone still concedes; with
 * more than one other side left they fight on without it. When nobody else
 * plays, the battle waits for the player instead: there is no one to win it.
 * A seat given to the
 * computer is the computer's for good, which is recorded in the same way.
 */
import { createHash } from 'node:crypto';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';
import type {
  GameSide,
  IGameSession,
  IUnitControlChangedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { battleSidesOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import {
  fieldCommands,
  matchUnitOwners,
  missionSlotId,
  type ICommandedUnit,
  type UnitOwners,
} from '@/lib/multiplayer/unitCommand';
import {
  COMPUTER_CONTROLLER,
  GameStatus,
} from '@/types/gameplay/GameSessionInterfaces';
import { isPlayingSeat, type IMatchSeat } from '@/types/multiplayer/Lobby';
import { sidesStanding } from '@/utils/gameplay/battleSides';
import { createUnitControlChangedEvent } from '@/utils/gameplay/gameEvents/unitControl';
import { unitsAndReinforcements } from '@/utils/gameplay/gameState/reinforcementState';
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
}

interface IUnitControlSituation {
  readonly hostPlayerId: string;
  /** The players who brought units to a side, on the field or lost. */
  readonly playersOf: (side: string) => readonly string[];
  readonly commands: readonly ICommandedUnit[];
  /** Connected players and when each connected. */
  readonly connectedSince: ReadonlyMap<string, number>;
  /** Players whose reconnect time ran out and who are still away. */
  readonly lost: ReadonlySet<string>;
  /** True when the battle reached a new phase since the last settlement. */
  readonly newPhase: boolean;
}

/**
 * The teammate who takes over on a side: the host when they fight there,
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
    const away = !now.connectedSince.has(commander);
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
            }
          : null;
      this.loaded = meta.coopMission !== undefined;
    } catch (cause) {
      logger.warn('[ServerMatchHostUnitControl] crew lookup failed', cause);
    }
  }

  /** Those still on their way as well: the host may choose where they arrive. */
  private units() {
    return unitsAndReinforcements(this.host.session().currentState);
  }

  private commands(): readonly ICommandedUnit[] {
    return this.crew ? fieldCommands(this.crew.owners, this.units()) : [];
  }

  private commanders(): readonly string[] {
    return Array.from(new Set(this.commands().map((unit) => unit.commander)));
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

  /** The sides the player brought units to. */
  private sidesOf(playerId: string): readonly GameSide[] {
    const units = this.units();
    return Array.from(
      new Set(
        Array.from(this.crew?.owners ?? []).flatMap(([unitId, owner]) => {
          const side = owner === playerId ? units[unitId]?.side : undefined;
          return side ? [side] : [];
        }),
      ),
    );
  }

  /**
   * The player is not waited for any longer. Returns the sides whose units
   * stay without a commander for good, so that they have to concede: none in
   * a mission or when nobody else plays, and in a hosted match those where
   * `mayReturn` holds for no teammate. Null when the crew is unknown.
   */
  noteLost(
    playerId: string,
    mayReturn: (playerId: string) => boolean,
  ): readonly GameSide[] | null {
    if (!this.crew) return null;
    const connected = this.host.connectedSince();
    if (connected.has(playerId)) return [];
    const others = this.commanders().filter((other) => other !== playerId);
    const sides = this.sidesOf(playerId);
    const alone =
      this.crew.slots === null || others.length === 0
        ? []
        : sides.filter(
            (side) =>
              !this.playersOf(side).some(
                (other) =>
                  other !== playerId &&
                  (connected.has(other) || mayReturn(other)),
              ),
          );
    if (alone.length < sides.length) this.lost.add(playerId);
    return alone;
  }

  /**
   * The computer has a seat of the player for the rest of the battle. Returns
   * the step that writes it into the battle for each unit of that seat. The
   * seats already decide who plays the unit, so a failed write loses only the
   * line in the log.
   */
  noteSeatReplaced = async (playerId: string): Promise<() => Promise<void>> => {
    const owned = this.commands().filter(({ owner }) => owner === playerId);
    this.noteLost(playerId, () => true);
    await this.load();
    const units = owned.filter(
      ({ unitId }) => this.crew?.owners.get(unitId) !== playerId,
    );
    return async () => {
      const ctx = this.host.context();
      if (units.length === 0 || !this.mayChange(ctx)) return;
      try {
        await this.commitChanges(
          ctx,
          units.map(({ unitId }) => ({
            unitId,
            ownerPlayerId: playerId,
            controllerPlayerId: COMPUTER_CONTROLLER,
            reason: 'given-to-computer',
          })),
        );
      } catch (cause) {
        logger.error('[ServerMatchHostUnitControl] change not stored', cause);
      }
    };
  };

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

  /** A player with no unit left on the field does not hold up the battle. */
  battleNeeds(playerId: string): boolean {
    return !this.crew || this.commanders().includes(playerId);
  }

  /** Whether every commander is here; null when the crew is unknown. */
  crewConnected(): boolean | null {
    if (!this.crew) return null;
    const connected = this.host.connectedSince();
    return this.commanders().every((playerId) => connected.has(playerId));
  }

  /**
   * Whether every player of a hosted match is out of the battle, so that only
   * the computer still has units in it.
   */
  onlyComputersFight(): boolean {
    return Boolean(this.crew?.slots) && this.commanders().length === 0;
  }

  /** Commanders whose time ran out and for whom nobody can stand in yet. */
  unattended(): readonly string[] {
    const connected = this.host.connectedSince();
    return this.commanders().filter(
      (playerId) => this.lost.has(playerId) && !connected.has(playerId),
    );
  }

  /** The player's seats on one side of the battle. */
  private slotsOn(side: string, playerId: string): readonly string[] {
    return (this.crew?.slots?.get(playerId) ?? []).flatMap((seat) =>
      seat.side === side ? [seat.slotId] : [],
    );
  }

  /**
   * The seats of `unattended` on the side of each unit that waits, as a pause
   * names them. A stand-in who has no seat there any more is named by the seat
   * of the unit's owner.
   */
  unattendedSlots(): readonly string[] {
    const unattended = this.unattended();
    return Array.from(
      new Set(
        this.commands()
          .filter(({ commander }) => unattended.includes(commander))
          .flatMap(({ commander, owner, side }) => {
            const own = this.slotsOn(side, commander);
            if (own.length > 0) return own;
            const owners = this.slotsOn(side, owner);
            return owners.length > 0 ? owners : [missionSlotId(commander)];
          }),
      ),
    );
  }

  /**
   * Commanders who are away and not given up on; the caller skips those
   * whose reconnect time runs already. In a hosted match nobody, until a
   * seated player is connected; from then on every one of them, whether or
   * not they ever opened the battle. In a mission only those who did
   * (`hasOpened`): the others are waited for without a reconnect time.
   */
  unannouncedAbsentees(
    hasOpened: (playerId: string) => boolean,
  ): readonly string[] {
    const connected = this.host.connectedSince();
    const slots = this.crew?.slots;
    if (slots && !Array.from(slots.keys()).some((id) => connected.has(id)))
      return [];
    return this.commanders().filter(
      (playerId) =>
        !this.lost.has(playerId) &&
        !connected.has(playerId) &&
        (Boolean(slots) || hasOpened(playerId)),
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

  /**
   * Whether two or more sides fight on without these. False when their
   * concession ends the battle.
   */
  fightsOnWithout(sides: readonly GameSide[]): boolean {
    const standing = sidesStanding(this.host.session().currentState);
    return standing.filter((side) => !sides.includes(side)).length > 1;
  }

  /** Commits that a side gives up. Runs inside the match queue. */
  async concede(side: GameSide): Promise<void> {
    const ctx = this.host.context();
    const { currentState } = this.host.session();
    if (ctx.closed || currentState.status !== GameStatus.Active) return;
    if (!sidesStanding(currentState).includes(side)) return;
    await this.commit(ctx, side, (scratch) => scratch.concede(side));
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
      connectedSince: this.host.connectedSince(),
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
      for (const change of changes) {
        const { id, events, currentState } = scratch.getSession();
        scratch.appendEvent(
          createUnitControlChangedEvent({
            ...change,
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
    subject: GameSide | readonly IUnitControlChangedPayload[],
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
