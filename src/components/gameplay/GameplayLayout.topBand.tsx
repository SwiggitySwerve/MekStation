import React from 'react';

import type { GameSide, IGameSession } from '@/types/gameplay';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

import {
  TacticalTurnRail,
  type TacticalTurnRailProps,
} from './TacticalTurnRail';
import { turnStage } from './turnSequence/turnPresentation';

type PhaseQueueProjection = React.ComponentProps<
  typeof TacticalTurnRail
>['projection'];

/** The turn order of the battle, a panel of its own beside the board. */
export function GameplayTopBand({
  projection,
  session,
  shellMode,
  playerSide,
  isHiddenFromViewer,
  selectedUnitId,
  onUnitSelect,
  onInspectDestroyed,
}: {
  readonly projection: PhaseQueueProjection;
  readonly session: IGameSession;
  readonly shellMode: ShellMode;
  readonly playerSide: GameSide;
  readonly isHiddenFromViewer: (unitId: string) => boolean;
  readonly selectedUnitId: string | null;
  readonly onUnitSelect: (unitId: string | null) => void;
  readonly onInspectDestroyed?: TacticalTurnRailProps['onInspectDestroyed'];
}): React.ReactElement {
  return (
    <TacticalTurnRail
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
      isHiddenFromViewer={isHiddenFromViewer}
      selectedUnitId={selectedUnitId}
      onUnitSelect={onUnitSelect}
      onInspectDestroyed={onInspectDestroyed}
      battleMorale={session.currentState.battleMorale}
    />
  );
}
