/**
 * Unit control in a co-op mission when a player loses connection.
 *
 * Every human is on one side there, so conceding for a missing player would
 * lose the mission for all. A teammate takes over the missing player's units
 * instead, and the owner gets them back after reconnecting. Each change is a
 * `UnitControlChanged` event, so a restarted server and a replay both know
 * who commanded what. Versus matches never reach this module's rules.
 *
 * @spec openspec/specs/multiplayer-server/spec.md
 */
import { createHash } from 'node:crypto';

import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IGameSession,
  IUnitControlChangedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  fieldCommands,
  readUnitOwners,
  type ICommandedUnit,
  type UnitOwners,
} from '@/lib/multiplayer/coopUnitControl';
import { GameStatus } from '@/types/gameplay/GameSessionInterfaces';
import { createUnitControlChangedEvent } from '@/utils/gameplay/gameEvents/unitControl';
import { logger } from '@/utils/logger';

import type { IServerMatchHostIntentContext } from './ServerMatchHostIntent';

import { acceptedHead } from './CoopOpponentDriver';
import { decideCommandBatch } from './ServerMatchHostDecision';
import { commitJournalAuthorityCommand } from './ServerMatchHostJournalAuthority';

/** Intent ids with this prefix belong to the server; clients may not use it. */
export const UNIT_CONTROL_INTENT_PREFIX = 'coop-control:';

interface ICoopCrew {
  readonly hostPlayerId: string;
  readonly owners: UnitOwners;
}

export interface IUnitControlSituation extends ICoopCrew {
  readonly commands: readonly ICommandedUnit[];
  /** Connected players and when each connected. */
  readonly connectedSince: ReadonlyMap<string, number>;
  /** Players whose reconnect time ran out and who are still away. */
  readonly lost: ReadonlySet<string>;
  /** True when the battle reached a new phase since the last settlement. */
  readonly newPhase: boolean;
}

/**
 * The teammate who takes over: the campaign host when they fight in this
 * battle, otherwise the longest-connected player who does. A spectator, or
 * a GM without units here, never qualifies.
 */
function chooseStandIn(now: IUnitControlSituation): string | undefined {
  const present = Array.from(new Set(now.owners.values())).filter((playerId) =>
    now.connectedSince.has(playerId),
  );
  if (present.includes(now.hostPlayerId)) return now.hostPlayerId;
  return present.sort(
    (a, b) => now.connectedSince.get(a)! - now.connectedSince.get(b)!,
  )[0];
}

/**
 * The control changes due now. A returned owner waits for the next phase so
 * the stand-in's move in progress is not lost, unless the stand-in is gone.
 */
export function planUnitControl(
  now: IUnitControlSituation,
): readonly IUnitControlChangedPayload[] {
  const standIn = chooseStandIn(now);
  return now.commands.flatMap(({ unitId, owner, commander }) => {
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
    if (!away || !now.lost.has(commander) || standIn === undefined) return [];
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
  /** Null until loaded, and for every match that is not a co-op mission. */
  private crew: ICoopCrew | null = null;
  private loaded = false;
  private readonly lost = new Set<string>();
  /** The phase the last settlement saw; a later phase hands units back. */
  private settledPhase: string | null = null;

  constructor(private readonly host: IUnitControlHost) {}

  /** Reads the crew once. A failed read is retried by the next caller. */
  async load(): Promise<void> {
    if (this.loaded) return;
    try {
      const meta = await this.host.store().getMatchMeta(this.host.matchId());
      const owners = readUnitOwners(
        meta.unitBootstrap?.filter((unit) => unit.side === 'player'),
      );
      if (meta.coopMission && !meta.coopCampaign && owners.size > 0)
        this.crew = { hostPlayerId: meta.hostPlayerId, owners };
      this.loaded = true;
    } catch (cause) {
      logger.warn('[ServerMatchHostUnitControl] crew lookup failed', cause);
    }
  }

  private commands(): readonly ICommandedUnit[] {
    return this.crew
      ? fieldCommands(this.crew.owners, this.host.session().currentState.units)
      : [];
  }

  private commanders(): readonly string[] {
    return Array.from(new Set(this.commands().map((unit) => unit.commander)));
  }

  /** The player's reconnect time ran out. False outside a co-op mission. */
  noteLost(playerId: string): boolean {
    if (!this.crew) return false;
    if (!this.host.connectedSince().has(playerId)) this.lost.add(playerId);
    return true;
  }

  noteReturned(playerId: string): void {
    this.lost.delete(playerId);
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

  /** Commanders whose time ran out and for whom nobody can stand in yet. */
  unattended(): readonly string[] {
    const connected = this.host.connectedSince();
    return this.commanders().filter(
      (playerId) => this.lost.has(playerId) && !connected.has(playerId),
    );
  }

  /** Commanders who are away and have no reconnect time running yet. */
  unannouncedAbsentees(): readonly string[] {
    const connected = this.host.connectedSince();
    return this.commanders().filter(
      (playerId) => !this.lost.has(playerId) && !connected.has(playerId),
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
    const session = this.host.session();
    const { status, turn, phase } = session.currentState;
    if (
      !this.crew ||
      ctx.closed ||
      ctx.rollbackBlockReason ||
      status !== GameStatus.Active
    )
      return [];
    const reached = `${turn}|${phase}`;
    const changes = planUnitControl({
      ...this.crew,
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
      const messages = await this.commit(ctx, changes);
      if (!messages.some((message) => message.kind === 'Error'))
        this.settledPhase = reached;
      return messages;
    } catch (cause) {
      // The units keep their commander. The next settlement tries again.
      logger.error('[ServerMatchHostUnitControl] change not stored', cause);
      return [];
    }
  }

  private async commit(
    ctx: IServerMatchHostIntentContext,
    changes: readonly IUnitControlChangedPayload[],
  ): Promise<readonly IServerMessage[]> {
    const digest = createHash('sha256')
      .update(JSON.stringify([ctx.matchId, ...acceptedHead(ctx), changes]))
      .digest('hex');
    const result = await commitJournalAuthorityCommand(
      ctx,
      {
        playerId: 'server:coop-control',
        intentId: `${UNIT_CONTROL_INTENT_PREFIX}${digest}`,
      },
      (deps) =>
        decideCommandBatch(
          ctx.session,
          (scratch) => {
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
          },
          deps,
        ),
    );
    return result.messages;
  }
}
