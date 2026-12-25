/**
 * GameplayTopBand owns both the `top-band` and `morale-band` shell slots so
 * morale reads inside the compact battle header, not a separate band.
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IGameSession } from '@/types/gameplay';

import { GamePhase, GameSide } from '@/types/gameplay';

import { GameplayTopBand } from '../GameplayLayout.topBand';
import {
  TacticalCommandShell,
  useShellSlotRegistryContext,
} from '../TacticalCommandShell';

function OwnerProbe(): React.ReactElement {
  const registry = useShellSlotRegistryContext();
  // Slots register in effects, so read the owner through the registry's
  // subscription rather than once at render.
  const ownerId = React.useSyncExternalStore(
    registry.subscribe,
    () => registry.getOwner('morale-band')?.ownerId ?? 'none',
  );
  return <output data-testid="morale-owner">{ownerId}</output>;
}

function session(withMorale: boolean): IGameSession {
  return {
    units: [],
    config: { turnLimit: 0 },
    currentState: {
      turn: 2,
      phase: GamePhase.Movement,
      units: {},
      ...(withMorale
        ? {
            battleMorale: {
              [GameSide.Player]: 'CONFIDENT',
              [GameSide.Opponent]: 'BROKEN',
            },
          }
        : {}),
    },
  } as unknown as IGameSession;
}

function renderBand(
  withMorale: boolean,
  shown: IGameSession = session(withMorale),
  playerSide = GameSide.Player,
  shellMode: 'combat' | 'spectator' = 'combat',
): void {
  render(
    <TacticalCommandShell viewerPlayerId="viewer">
      <GameplayTopBand
        projection={{
          round: 2,
          phase: GamePhase.Movement,
          activeSide: GameSide.Player,
          activeUnitId: null,
          initiativeOrder: [],
          unresolvedUnits: [],
          blockers: [],
        }}
        session={shown}
        shellMode={shellMode}
        playerSide={playerSide}
        isHiddenFromViewer={() => false}
        selectedUnitId={null}
        onUnitSelect={jest.fn()}
        isNarrow={false}
        drawerOpen={false}
        onToggleDrawer={jest.fn()}
      />
      <OwnerProbe />
    </TacticalCommandShell>,
  );
}

describe('GameplayTopBand morale', () => {
  it('mounts the morale-band slot inside the turn rail', () => {
    renderBand(true);
    const rail = screen.getByTestId('tactical-turn-rail');
    expect(within(rail).getByTestId('morale-level-player')).toHaveTextContent(
      'Confident',
    );
    expect(screen.getByTestId('morale-owner')).toHaveTextContent(
      'MoraleIndicator',
    );
  });

  it('leaves the morale-band slot unowned without battle morale', () => {
    renderBand(false);
    expect(screen.queryByTestId('morale-indicator')).toBeNull();
    expect(screen.getByTestId('morale-owner')).toHaveTextContent('none');
  });
});

describe('GameplayTopBand mission', () => {
  const base = (): IGameSession => {
    const plain = session(false);
    return {
      ...plain,
      currentState: {
        ...plain.currentState,
        mission: { kind: 'base', attacker: 'player', crippledAtStart: [] },
        objectives: {
          '0,0': {
            controlSide: 'player',
            holdProgress: 1,
            holdTurnsRequired: 2,
          },
        },
      },
    } as unknown as IGameSession;
  };

  it.each([
    [GameSide.Player, 'combat', 'Take the Base', 'You Hold It 1/2'],
    [GameSide.Opponent, 'combat', 'Hold the Base', 'Enemy Holds It 1/2'],
    [GameSide.Player, 'spectator', 'Base', 'Attackers Hold It 1/2'],
  ] as const)(
    'shows the goal and standing to a %s reader in %s',
    (side, mode, goal, standing) => {
      renderBand(false, base(), side, mode);
      expect(screen.getByTestId('battle-goal')).toHaveTextContent(goal);
      expect(screen.getByTestId('battle-standing')).toHaveTextContent(standing);
    },
  );

  it('names the turn before the side of reinforcements still to come', () => {
    const plain = session(false);
    const waiting = {
      ...plain,
      currentState: {
        ...plain.currentState,
        reinforcements: { late: { turn: 4, unit: { side: 'opponent' } } },
      },
    } as unknown as IGameSession;
    renderBand(false, waiting, GameSide.Player, 'combat');
    expect(screen.getByTestId('battle-standing')).toHaveTextContent(
      'Turn 4: Enemy Reinforcements',
    );
  });
});
