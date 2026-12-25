/**
 * A unit that withdrew, or that a GM marked as rescued, is off the map: its
 * hex is free by the rules, so no board may still draw it there. A unit whose
 * pilot ejected is out of the battle too, but stays as a wreck.
 */
import { buildSoloTokens } from '@/components/gameplay/soloBattle/soloBattleBoard.model';
import {
  buildSpectatorTokens,
  buildUnitInfoLookup,
} from '@/components/gameplay/SpectatorView.logic';
import { deriveHexMapStateFromEvents } from '@/hooks/replay/useHexMapStateFromEvents';
import { buildGameplayTokens } from '@/lib/battle-session/gameplayTokens';
import {
  GamePhase,
  GameSide,
  type IGameSession,
  type IUnitToken,
} from '@/types/gameplay';
import { createGmCorrectionAppliedEvent } from '@/utils/gameplay/gameEvents/gmCorrection';
import {
  createUnitEjectedEvent,
  createUnitRetreatedEvent,
} from '@/utils/gameplay/gameEvents/statusPhysical';
import {
  appendEvent,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

const unit = (id: string, side: GameSide) => ({
  id,
  name: id,
  side,
  unitRef: id,
  pilotRef: `pilot-${id}`,
  gunnery: 4,
  piloting: 5,
});

const battle = startGame(
  createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      unit('leaves', GameSide.Player),
      unit('stays', GameSide.Player),
      unit('enemy', GameSide.Opponent),
    ],
  ),
  GameSide.Player,
);

const ids = (tokens: readonly { readonly unitId: string }[]) =>
  tokens.map(({ unitId }) => unitId);

const BOARDS: Record<string, (session: IGameSession) => readonly IUnitToken[]> =
  {
    tactical: (session) =>
      buildGameplayTokens({
        currentState: session.currentState,
        config: session.config,
        session,
        unitInfoLookup: buildUnitInfoLookup(session),
        selectedUnitId: null,
        validTargetIds: [],
        activeTargetId: null,
        playerSide: GameSide.Player,
        localFogPlayerId: 'player',
        visibilityState: { ...session.currentState, sideOwners: null },
        fogContactMemory: new Map(),
      }),
    solo: (session) =>
      buildSoloTokens(session, {
        playerIds: new Set(['leaves', 'stays']),
        activeUnitId: null,
        inspectedUnitId: null,
        targetUnitId: null,
        validTargetIds: new Set(),
      }),
    spectator: (session) =>
      buildSpectatorTokens(session, buildUnitInfoLookup(session)),
    'replay and hosted': ({ events }) =>
      deriveHexMapStateFromEvents(events, events.length).tokens,
  };

const EXITS = {
  withdrew: createUnitRetreatedEvent(
    battle.id,
    battle.events.length,
    1,
    GamePhase.Movement,
    'leaves',
    'north',
  ),
  'was rescued': createGmCorrectionAppliedEvent(battle, {
    family: 'rescue',
    unitId: 'leaves',
  }),
};

const EJECTED = createUnitEjectedEvent(
  battle.id,
  battle.events.length,
  1,
  GamePhase.Movement,
  'leaves',
  'player_declared',
);

describe.each(Object.entries(BOARDS))('the %s board', (_name, shown) => {
  it.each(Object.entries(EXITS))('drops a unit that %s', (_exit, event) => {
    expect(ids(shown(battle))).toContain('leaves');
    expect(ids(shown(appendEvent(battle, event)))).toEqual(['stays', 'enemy']);
  });

  it('shows a unit whose pilot ejected as a wreck', () => {
    const wrecks = (session: IGameSession) =>
      ids(shown(session).filter(({ isDestroyed }) => isDestroyed));
    expect(wrecks(battle)).toEqual([]);
    expect(wrecks(appendEvent(battle, EJECTED))).toEqual(['leaves']);
  });
});
