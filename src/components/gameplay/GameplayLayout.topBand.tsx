import React from 'react';

import type { GameSide, IGameSession } from '@/types/gameplay';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';

import { MoraleIndicator } from './MoraleIndicator';
import { ShellSlot } from './TacticalCommandShell';
import {
  TacticalTurnRail,
  type PhaseAdvanceControlProps,
  type TacticalTurnRailProps,
} from './TacticalTurnRail';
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
            ? turnInstruction(session.currentState, playerSide)
            : undefined
        }
        goal={battleGoal(session.currentState, session.config.turnLimit)}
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

/**
 * @deprecated Standalone morale band kept for compatibility; GameplayTopBand
 * now mounts the `morale-band` slot inside the turn rail. Do not render both.
 */
export function GameplayMoraleBand({
  session,
}: {
  readonly session: IGameSession;
}): React.ReactElement | null {
  if (!session.currentState.battleMorale) return null;

  return (
    <ShellSlot id="morale-band" ownerId="MoraleIndicator">
      <MoraleIndicator
        battleMorale={session.currentState.battleMorale}
        className="mx-2 mt-1"
      />
    </ShellSlot>
  );
}
