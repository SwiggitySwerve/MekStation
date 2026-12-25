/**
 * The torso turn a player is still choosing shows on that player's map only:
 * it is added to the drawn token, never to the session other players read.
 */
import type { IGameSession, IUnitGameState } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { Facing, GameSide } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { buildViewerVisibility } from '@/utils/gameplay/viewerVisibility';

import { buildGameplayTokenProjection } from '../GameplayLayout.tokens';

function battle(shooter: Partial<IUnitGameState> = {}) {
  const session = advancePhase(
    rollInitiative(
      startGame(
        createGameSession(
          {
            mapRadius: 8,
            turnLimit: 0,
            optionalRules: [],
            victoryConditions: [],
          },
          [
            baseGameUnit({ id: 'shooter', unitType: UnitType.BATTLEMECH }),
            baseGameUnit({
              id: 'enemy',
              side: GameSide.Opponent,
              unitType: UnitType.BATTLEMECH,
            }),
          ],
        ),
        GameSide.Player,
      ),
    ),
  );
  const { units } = session.currentState;
  return {
    ...session,
    currentState: {
      ...session.currentState,
      units: {
        ...units,
        shooter: {
          ...units.shooter,
          facing: Facing.North,
          secondaryFacing: undefined,
          ...shooter,
        },
      },
    },
  };
}

/** The turn being chosen as drawn on each unit's token. */
function planned(
  session: IGameSession,
  composingUnitId: string | null,
  composedTwist: Facing | null,
) {
  const viewer = buildViewerVisibility(session, null, GameSide.Player);
  const tokens = buildGameplayTokenProjection({
    currentState: session.currentState,
    config: session.config,
    session,
    unitInfoLookup: viewer.unitInfoLookup,
    selectedUnitId: 'shooter',
    validTargetIds: [],
    activeTargetId: null,
    validPhysicalTargetIds: [],
    activePhysicalTargetId: null,
    playerSide: GameSide.Player,
    localFogPlayerId: viewer.localFogPlayerId,
    visibilityState: viewer.visibilityState,
    fogContactMemory: new Map(),
    combatGrid: null,
    unitWeapons: {},
    hasInteractiveSession: true,
    composingUnitId,
    composedTwist,
  });
  return Object.fromEntries(tokens.map((t) => [t.unitId, t.plannedTorso]));
}

describe('the torso turn being chosen', () => {
  it('shows on the composing unit only and leaves the session alone', () => {
    const session = battle();
    const before = JSON.stringify(session);
    expect(planned(session, 'shooter', Facing.Northeast)).toEqual({
      shooter: Facing.Northeast,
      enemy: undefined,
    });
    expect(JSON.stringify(session)).toBe(before);
  });

  it('shows a declared torso being turned back to the front', () => {
    const session = battle({ secondaryFacing: Facing.Northeast });
    expect(planned(session, 'shooter', Facing.North).shooter).toBe(
      Facing.North,
    );
  });

  it.each([
    ['nothing is chosen', {}, 'shooter', null],
    ['the choice is the present facing', {}, 'shooter', Facing.North],
    [
      'the choice is the declared torso',
      { secondaryFacing: Facing.Northeast },
      'shooter',
      Facing.Northeast,
    ],
    ['no attack is being composed', {}, null, Facing.Northeast],
  ])('shows nothing when %s', (_, state, composing, twist) => {
    expect(planned(battle(state), composing, twist).shooter).toBeUndefined();
  });

  it('shows nothing for a vehicle, whose choice is its turret', () => {
    const session = catalogBattle(
      'vehicles/Vedette Medium Tank',
      3,
    ).session.getSession();
    const { facing } = session.currentState.units.attacker;
    const turned = ((facing + 2) % 6) as Facing;
    expect(planned(session, 'attacker', turned).attacker).toBeUndefined();
  });
});
