import React from 'react';

import type { GameSide, IGameSession } from '@/types/gameplay';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

import { viewerSideOf } from './GameplayLayout.types';
import { ShellSlot } from './TacticalCommandShell';
import {
  TacticalTurnRail,
  type PhaseAdvanceControlProps,
  type TacticalTurnRailProps,
} from './TacticalTurnRail';
import { shownBattleGoal } from './turnSequence/shownBattleGoal';
import { turnStage, turnInstruction } from './turnSequence/turnPresentation';

type PhaseQueueProjection = React.ComponentProps<
  typeof TacticalTurnRail
>['projection'];

/**
 * Morale renders inside the compact battle header but still owns the named
 * `morale-band` slot, so slot elections and viewport reallocation keep working.
 */
function wrapInMoraleBand(morale: React.ReactNode): React.ReactNode {
  return (
    <ShellSlot id="morale-band" ownerId="MoraleIndicator">
      {morale}
    </ShellSlot>
  );
}

export function GameplayTopBand({
  rosterOnly,
  projection,
  session,
  shellMode,
  playerSide,
  isHiddenFromViewer,
  selectedUnitId,
  onUnitSelect,
  isNarrow,
  drawerOpen,
  onToggleDrawer,
  phaseAdvanceControl,
  passControl,
}: {
  readonly rosterOnly?: boolean;
  readonly projection: PhaseQueueProjection;
  readonly session: IGameSession;
  readonly shellMode: ShellMode;
  readonly playerSide: GameSide;
  readonly isHiddenFromViewer: (unitId: string) => boolean;
  readonly selectedUnitId: string | null;
  readonly onUnitSelect: (unitId: string | null) => void;
  readonly isNarrow: boolean;
  readonly drawerOpen: boolean;
  readonly onToggleDrawer: () => void;
  readonly phaseAdvanceControl?: PhaseAdvanceControlProps;
  readonly passControl?: TacticalTurnRailProps['passControl'];
}): React.ReactElement {
  return (
    <ShellSlot id="top-band" ownerId="TacticalTurnRail">
      <TacticalTurnRail
        rosterOnly={rosterOnly}
        projection={projection}
        gameUnits={session.units}
        unitStates={session.currentState.units}
        shellMode={shellMode}
        playerSide={playerSide}
        turn={session.currentState.turn}
        phase={session.currentState.phase}
        stageLabel={
          session.currentState.sequencedTurns
            ? turnStage(session.currentState)
            : undefined
        }
        phaseHelp={
          session.currentState.sequencedTurns
            ? turnInstruction(
                session.currentState,
                viewerSideOf({ shellMode, playerSide }),
              )
            : undefined
        }
        goal={shownBattleGoal(
          session.currentState,
          session.config.turnLimit,
          viewerSideOf({ shellMode, playerSide }),
        )}
        passControl={passControl}
        isHiddenFromViewer={isHiddenFromViewer}
        selectedUnitId={selectedUnitId}
        onUnitSelect={onUnitSelect}
        drawer={
          isNarrow
            ? {
                isDrawerOpen: drawerOpen,
                onToggleDrawer,
              }
            : undefined
        }
        phaseAdvanceControl={phaseAdvanceControl}
        battleMorale={session.currentState.battleMorale}
        wrapMorale={wrapInMoraleBand}
      />
    </ShellSlot>
  );
}
