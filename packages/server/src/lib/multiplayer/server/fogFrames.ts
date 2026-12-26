/**
 * The frames of a match with hidden information. Each side, and the watchers,
 * have one stream: at most one frame for each recorded event, folded from the
 * record alone. Live delivery, a reconnect and a restarted server read the
 * same stream, so they cannot disagree about what somebody was told.
 * Rules: `lib/battle-session/fogView/FogView.RULES.md`.
 */
import type { IAuthorizedViewer } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { FogAudience, IFogFramePayload } from '@/types/gameplay/FogView';

import { FogViewFold } from '@/lib/battle-session/fogView/fold';
import { isSpectatorPlayer } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { FOG_FRAME_TYPE } from '@/types/gameplay/FogView';
import {
  GameEventType,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { battleSides } from '@/utils/gameplay/battleSides';

/** `all`: the full record, as in a match without hidden information. */
export type FogAccess = FogAudience | 'all';

/** Whether this viewer is the game master of the match. */
export function leadsMatch(
  meta: Pick<IMatchMeta, 'hostPlayerId'>,
  viewer: Pick<IAuthorizedViewer, 'principalId' | 'role'>,
): boolean {
  return viewer.role === 'gm' || viewer.principalId === meta.hostPlayerId;
}

/** Whether the host has units in a co-op mission; yes where it is not stored. */
const hostDeploys = ({
  coopMission,
  hostPlayerId,
}: Pick<IMatchMeta, 'coopMission' | 'hostPlayerId'>): boolean =>
  coopMission?.deployingPlayerIds?.includes(hostPlayerId) ?? true;

/**
 * What a member of a match may be sent. Playing outranks every other role: a
 * game master or host who holds a side knows what that side knows. A host
 * without a side is the game master. Somebody who plays every side has all
 * of it anyway; the lobby gives nobody two sides of several, who would else
 * see for both. Seats change hands freely in the lobby, the host's too, so
 * nobody is shown more than a watcher before the launch. In a co-op mission
 * everybody but a host who deploys nothing is on the players' side, whether
 * they deploy or not.
 */
export function fogAccess(
  meta: Pick<
    IMatchMeta,
    | 'config'
    | 'coopMission'
    | 'hostPlayerId'
    | 'playerIds'
    | 'seats'
    | 'sideAssignments'
    | 'status'
    | 'unitBootstrap'
  >,
  viewer: Pick<IAuthorizedViewer, 'principalId' | 'role'>,
): FogAccess {
  if (meta.config.fogOfWar !== true) return 'all';
  if (meta.status === 'lobby') return 'watcher';
  const outside = leadsMatch(meta, viewer) ? 'all' : 'watcher';
  if (meta.coopMission) {
    if (viewer.principalId === meta.hostPlayerId && !hostDeploys(meta))
      return 'all';
    return meta.playerIds.includes(viewer.principalId)
      ? GameSide.Player
      : 'watcher';
  }
  if (isSpectatorPlayer(meta.seats ?? [], viewer.principalId)) return outside;
  const [side, ...others] = new Set(
    meta.sideAssignments
      .filter(({ playerId }) => playerId === viewer.principalId)
      .map((assignment) => assignment.side),
  );
  if (side === undefined) return outside;
  if (others.length > 0) {
    const units = (meta.unitBootstrap ?? []).map((unit) => ({
      side: unit.side as GameSide,
    }));
    const holdsAll = battleSides(units).length === others.length + 1;
    return holdsAll ? 'all' : 'watcher';
  }
  return side as GameSide;
}

type LedMatch = Parameters<typeof fogAccess>[0];

/**
 * Whether `playerId` is the host and holds no side: they sit with the watchers
 * or, in a co-op mission, which has no seats for them, deploy nothing.
 */
export function hostsAsWatcher(meta: LedMatch, playerId: string): boolean {
  if (meta.hostPlayerId !== playerId) return false;
  return meta.coopMission
    ? !hostDeploys(meta)
    : isSpectatorPlayer(meta.seats ?? [], playerId);
}

/**
 * Whether `playerId` leads a match with hidden information without a side:
 * the only one who may tell a side what the other one hides.
 */
export function leadsFoggedMatch(meta: LedMatch, playerId: string): boolean {
  return meta.config.fogOfWar === true && hostsAsWatcher(meta, playerId);
}

/**
 * The rules by which sealed orders open for whoever is sent recorded events
 * live. In a match with hidden information that is only somebody who may read
 * the whole record, so sight does not matter to them.
 */
export function fullRecordConfig<T extends { readonly fogOfWar?: boolean }>(
  config: T | undefined,
): T | undefined {
  return config && { ...config, fogOfWar: false };
}

interface IStream {
  readonly fold: FogViewFold;
  readonly frames: IGameEvent[];
  /** How many recorded events the frames cover. */
  folded: number;
}

/** After this event nothing is hidden any more. */
const isEnd = (event: IGameEvent): boolean =>
  event.type === GameEventType.GameEnded;

export class FogFrames {
  private readonly log: IGameEvent[] = [];
  private readonly streams = new Map<FogAudience, IStream>();
  private ended: number | null = null;
  private reading: Promise<unknown> = Promise.resolve();
  /** Which history the log is of: a read begun under another is dropped. */
  private history = 0;

  public constructor(
    private readonly match: {
      readonly matchId: string;
      /** The served record from a sequence on, in order. */
      readonly read: (from: number) => Promise<readonly IGameEvent[]>;
    },
  ) {}

  /** Another history is served, so every stream starts again. */
  public reset(): void {
    this.history += 1;
    this.log.length = 0;
    this.streams.clear();
    this.ended = null;
  }

  /**
   * The frames of `audience` for the recorded events from `from` on. Each
   * carries the sequence of its recorded event for the delivery cursors; the
   * publication boundary takes that number off.
   */
  public async since(
    audience: FogAudience,
    from: number,
  ): Promise<readonly IGameEvent[]> {
    const { history } = this;
    await this.readOn();
    if (history !== this.history) return this.since(audience, from);
    return this.stream(audience).filter(({ sequence }) => sequence >= from);
  }

  /** The frame for one recorded event, or null if it tells nothing. */
  public async at(
    audience: FogAudience,
    sequence: number,
  ): Promise<IGameEvent | null> {
    if ((this.log.at(-1)?.sequence ?? -1) < sequence) {
      const { history } = this;
      await this.readOn();
      if (history !== this.history) return this.at(audience, sequence);
    }
    const frames = this.stream(audience);
    return frames.findLast((frame) => frame.sequence === sequence) ?? null;
  }

  /**
   * One read at a time: two at once would log the same events twice. A read
   * that was under way at a `reset` holds events that were taken back, so it
   * adds nothing and whoever asked reads again.
   */
  private async readOn(): Promise<void> {
    const read = this.reading.then(async () => {
      const { history } = this;
      const next = (this.log.at(-1)?.sequence ?? -1) + 1;
      const events = await this.match.read(next);
      if (history !== this.history) return;
      for (const event of events)
        if (event.sequence >= next) this.log.push(event);
    });
    this.reading = read.catch(() => undefined);
    await read;
  }

  private stream(audience: FogAudience): readonly IGameEvent[] {
    let stream = this.streams.get(audience);
    if (!stream) {
      const fold = new FogViewFold({
        gameId: this.match.matchId,
        audience,
      });
      stream = { fold, frames: [], folded: 0 };
      this.streams.set(audience, stream);
    }
    for (const event of this.log.slice(stream.folded)) {
      stream.folded += 1;
      const frame = this.frameOf(stream, event);
      if (frame) stream.frames.push(frame);
    }
    return stream.frames;
  }

  private frameOf(stream: IStream, event: IGameEvent): IGameEvent | null {
    // The battle is over and its record was sent: the rest is open.
    if (this.ended !== null && event.sequence > this.ended) return event;
    const shown = stream.fold.next(event);
    if (isEnd(event)) this.ended = event.sequence;
    else if (!shown) return null;
    const payload: IFogFramePayload = {
      changes: shown?.changes ?? [],
      events: shown?.events ?? [],
      ...(isEnd(event)
        ? { record: this.log.filter((e) => e.sequence <= event.sequence) }
        : {}),
    };
    const { gameId, sequence, timestamp, turn, phase } = event;
    // The id counts this stream's frames, not the recorded events.
    return {
      id: `${gameId}:view:${stream.frames.length}`,
      gameId,
      sequence,
      timestamp,
      type: FOG_FRAME_TYPE,
      turn,
      phase,
      payload,
    } as unknown as IGameEvent;
  }
}
