/** Test input for retained recordings, independent of the current opening writer.
 * @spec openspec/specs/replay-library/spec.md */
import {
  GameEventType,
  GamePhase,
  type IGameConfig,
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
  const payload =
    first.payload as import('@/types/gameplay').IGameCreatedPayload;
  const { houseRules: _rules, seed: _seed, ...config } = payload.config;
  return [
    { ...first, payload: { ...payload, config, replayFidelityVersion: 2 } },
    ...rest,
  ];
}
