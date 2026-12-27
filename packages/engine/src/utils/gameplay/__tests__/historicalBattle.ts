/** Test input for retained recordings, independent of the current opening writer.
 */
import {
  GameEventType,
  GamePhase,
  type IGameConfig,
  type IGameCreatedPayload,
  type IGameUnit,
  type IGameEvent,
} from '@/types/gameplay';

import { createEventBase } from '../gameEvents/base';

export function historicalBattleOpening(
  gameId: string,
  config: Omit<IGameConfig, 'houseRules'>,
  units: readonly IGameUnit[] = [],
  version: 1 | 2 | 'absent' = 2,
): IGameEvent {
  return {
    ...createEventBase(
      gameId,
      0,
      GameEventType.GameCreated,
      0,
      GamePhase.Initiative,
    ),
    payload: {
      ...(version === 'absent' ? {} : { replayFidelityVersion: version }),
      config,
      units,
    },
  };
}

/** Preserve IDs, placements and the complete event suffix of a test setup. */
export function historicalBattleEvents(
  events: readonly IGameEvent[],
): IGameEvent[] {
  const [first, ...rest] = events;
  if (first?.type !== GameEventType.GameCreated)
    throw new Error('Missing test opening');
  const payload = first.payload as IGameCreatedPayload;
  // A six-phase reader cannot reproduce a played alternating turn.
  // Opening-only fixtures share GameStarted and can retain that placement.
  if (
    payload.turnSequence &&
    rest.some((event) => event.type !== GameEventType.GameStarted)
  ) {
    throw new Error(
      'Build a six-phase source for a historical battle with played turns',
    );
  }
  // These synthetic release 2 openings predate both recorded settings and
  // the opt-in alternating order. Keep the original versioned input intact.
  const { turnSequence: _turnSequence, ...historical } = payload;
  const { houseRules: _rules, seed: _seed, ...config } = historical.config;
  return [
    { ...first, payload: { ...historical, config, replayFidelityVersion: 2 } },
    ...rest,
  ];
}

/** The payload of the log's `GameCreated`, which must be there. */
export function openingOf(events: readonly IGameEvent[]): IGameCreatedPayload {
  const created = events.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  if (!created) throw new Error('no GameCreated');
  return created.payload as IGameCreatedPayload;
}
