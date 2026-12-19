/**
 * The player's seedless copy of a producer 4 battle with a grounded
 * DropShip is accepted only when the server's opening places the ship's
 * whole footprint clear of other ground units, as the engine does.
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/changes/show-movement-consequences/specs/movement-system/spec.md
 */
import type {
  IGameCreatedPayload,
  IGameSession,
  IGameUnit,
} from '@/types/gameplay';

import { soloReplaySource } from '@/hooks/replay/soloReplayOpening';
import { deriveReplayState } from '@/hooks/replay/useSharedReplayPlayer.helpers';
import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { deployPlacementsFor } from '@/utils/gameplay/deployPlacement';
import { createGameEndedEvent } from '@/utils/gameplay/gameEvents/lifecycle';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';

const unit = (
  id: string,
  side: GameSide,
  overrides: Partial<IGameUnit> = {},
): IGameUnit => ({
  id,
  name: id,
  unitRef: id,
  pilotRef: id,
  side,
  gunnery: 4,
  piloting: 5,
  ...overrides,
});

it('accepts the server opening of a seedless producer 4 DropShip copy', () => {
  const units = [
    unit('p1', GameSide.Player),
    unit('p2', GameSide.Player, { unitType: UnitType.DROPSHIP }),
    unit('o1', GameSide.Opponent),
  ];
  const seeded = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 10,
      optionalRules: [],
      victoryConditions: ['elimination'],
      seed: 12,
    },
    units,
    { id: 'solo-footprint', sequencedTurns: true },
  );
  const openingState = seeded.currentState;
  // The engine moved the ship off its single-hex historical hex.
  expect(openingState.units.p2.position).not.toEqual(
    deployPlacementsFor(units, 8)[1].position,
  );

  const created = seeded.events[0];
  const { seed: _seed, ...config } = (created.payload as IGameCreatedPayload)
    .config;
  const events = [
    { ...created, payload: { ...created.payload, config } },
    createGameEndedEvent(
      seeded.id,
      1,
      0,
      GamePhase.Initiative,
      GameSide.Player,
      'concede',
    ),
  ];
  const { seed: _sessionSeed, ...sessionConfig } = seeded.config;
  const session: IGameSession = {
    ...seeded,
    config: sessionConfig,
    events,
    currentState: deriveReplayState(seeded.id, events, 1, openingState),
  };
  expect(session.currentState.status).toBe(GameStatus.Completed);

  expect(soloReplaySource(session, openingState)).toEqual({
    kind: 'verified-opening',
    openingState,
  });
});
