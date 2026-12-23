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

function renderBand(withMorale: boolean): void {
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
        session={session(withMorale)}
        shellMode="combat"
        playerSide={GameSide.Player}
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
