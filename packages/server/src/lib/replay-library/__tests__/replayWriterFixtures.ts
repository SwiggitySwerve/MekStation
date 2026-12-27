import { replayBvTotal } from '@/lib/replay-library/eventMetadata';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameUnit,
  type ITurnStartedPayload,
} from '@/types/gameplay';

/** A unit with only what the manifest builder reads; `bv` is what matters. */
export function unit(id: string, bv: number): IGameUnit {
  return {
    id,
    name: `unit-${id}`,
    side: GameSide.Player,
    bv,
    type: 'mech',
  } as unknown as IGameUnit;
}

export function writerEvents(gameId: string) {
  return {
    gameCreatedEvent(units: readonly IGameUnit[]): IGameEvent {
      const payload: IGameCreatedPayload = {
        config: {
          mapRadius: 10,
          turnLimit: 10,
          victoryConditions: ['destruction'],
          optionalRules: [],
        },
        units,
      };
      return {
        id: `${gameId}-evt-0`,
        gameId,
        sequence: 0,
        timestamp: new Date(0).toISOString(),
        type: GameEventType.GameCreated,
        turn: 0,
        phase: GamePhase.Initiative,
        payload,
      };
    },
    turnStartedEvent(sequence: number, turn: number): IGameEvent {
      const payload: ITurnStartedPayload = {};
      return {
        id: `${gameId}-evt-${sequence}`,
        gameId,
        sequence,
        timestamp: new Date(sequence * 1000).toISOString(),
        type: GameEventType.TurnStarted,
        turn,
        phase: GamePhase.Initiative,
        payload,
      };
    },
  };
}

/**
 * Writer tests need canonical units and recorded BV metadata. Pure metadata
 * tests keep their legacy BV-in-units fixtures to exercise that fallback.
 */
export function toRecordableGameCreatedFixture(event: IGameEvent): IGameEvent {
  const payload = event.payload as IGameCreatedPayload;
  return {
    ...event,
    payload: {
      ...payload,
      units: payload.units.map((entry) => ({
        id: entry.id,
        name: entry.name,
        side: entry.side,
        unitRef: entry.id,
        pilotRef: `${entry.id}-pilot`,
        gunnery: 4,
        piloting: 5,
      })),
      quickMeta: { bvTotal: replayBvTotal(event) ?? 0 },
    },
  };
}
