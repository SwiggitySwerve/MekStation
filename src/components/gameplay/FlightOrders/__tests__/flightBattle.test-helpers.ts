/** A small battle in the Movement phase: a player aircraft over an enemy 'Mech. */
import type {
  IGameSession,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';
import type { IAerospaceCombatState } from '@/utils/gameplay/aerospace/state';

import { InteractiveSession } from '@/engine/GameEngine';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase, GameSide, LockState } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

interface IFlightBattleOptions {
  readonly sequencedTurns?: boolean;
  readonly atlasMoved?: boolean;
}

/**
 * The fighter starts at the south edge heading north, standing still at
 * altitude 5 with safe thrust 6 (9 at most). The Atlas is in the middle.
 */
export function flightBattle(
  aero: Partial<IAerospaceCombatState> = {},
  unit: Partial<IUnitGameState> = {},
  /** The Atlas moves before an aircraft in flight. */
  { sequencedTurns, atlasMoved = false }: IFlightBattleOptions = {},
): IGameSession {
  const crew = { unitRef: 'x', pilotRef: 'p', gunnery: 4, piloting: 5 };
  const session = startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        { ...crew, id: 'atlas', name: 'Atlas', side: GameSide.Opponent },
        {
          ...crew,
          id: 'fighter',
          name: 'Stingray',
          side: GameSide.Player,
          unitType: UnitType.AEROSPACE,
          aerospaceInit: {
            maxSI: 8,
            armorByArc: {
              nose: 200,
              leftWing: 200,
              rightWing: 200,
              aft: 200,
            },
            heatSinks: 10,
            fuelPoints: 40,
            safeThrust: 6,
            maxThrust: 9,
            altitude: 5,
          },
        },
      ],
      { sequencedTurns },
    ),
    GameSide.Player,
  );
  const { atlas, fighter } = session.currentState.units;
  if (!atlas || fighter?.combatState?.kind !== 'aero')
    throw new Error('No fighter');
  const currentState: IGameState = {
    ...session.currentState,
    phase: GamePhase.Movement,
    units: {
      atlas: {
        ...atlas,
        position: { q: 0, r: 0 },
        ...(atlasMoved ? { lockState: LockState.Locked } : {}),
      },
      fighter: {
        ...fighter,
        position: { q: 0, r: 8 },
        facing: 0,
        ...unit,
        combatState: {
          kind: 'aero',
          state: { ...fighter.combatState.state, ...aero },
        },
      },
    },
  };
  stampFoldRevision(currentState, session.events);
  return { ...session, currentState };
}

export const gridOf = createRecoveredGridFromSession;

export function fighterOf(session: IGameSession): IUnitGameState {
  const { fighter } = session.currentState.units;
  if (!fighter) throw new Error('No fighter');
  return fighter;
}

/** Put a live engine on `session` into the store, the fighter selected. */
export function loadIntoStore(session: IGameSession): InteractiveSession {
  const interactiveSession = InteractiveSession.fromSession(session, () => 4);
  useGameplayStore.getState().reset();
  useGameplayStore.setState({ interactiveSession, session });
  useGameplayStore.getState().selectUnit('fighter');
  return interactiveSession;
}
