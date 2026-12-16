import React from 'react';

import type { InteractivePhase } from '@/stores/useGameplayStore';
import type {
  GameSide,
  ITacticalCommandContext,
  IUnitGameState,
  TacticalActionHandler,
} from '@/types/gameplay';
import type {
  IGameplaySessionIntents,
  IGameplaySessionPort,
} from '@/types/gameplay/GameplaySessionPort';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

import type { IAttackComposerContext } from './AttackIntentComposer';
import type { IMovementComposerContext } from './MovementIntentComposer';

import { ActionBar } from './ActionBar';
import { WithdrawalTrailingActions } from './GameplayLayout.sections';
import {
  TacticalActionDock,
  type ICommandPreviewInputs,
  type IGmTacticalInterventionSurface,
} from './TacticalActionDock';
import { describeDockInstruction } from './TacticalActionDock/TacticalActionDock.model';
import { ShellSlot } from './TacticalCommandShell';

// Interactive sessions host Concede and Withdraw as trailing controls wired
// to the session (WithdrawalTrailingActions). The registry copies would
// duplicate them, and the store has no handler for the registry Withdraw.
const INTERACTIVE_SESSION_SUPPRESSED_COMMANDS = [
  'utility.concede',
  'utility.withdraw',
] as const;

export function GameplayActionDockSlot({
  actionContext,
  shellMode,
  gmIntervention,
  onAction,
  commandPreviewInputs,
  composerDockContext,
  attackComposerContext,
  interactivePhase,
  isPlayerTurn,
  canUndo,
  interactiveSession,
  sessionId,
  playerSide,
  selectedUnit,
  commandGate,
  hasPhaseAdvanceControl = false,
  pendingUnitCount,
}: {
  readonly actionContext: ITacticalCommandContext;
  readonly shellMode: ShellMode;
  readonly gmIntervention: IGmTacticalInterventionSurface | undefined;
  readonly onAction: TacticalActionHandler;
  readonly commandPreviewInputs: ICommandPreviewInputs;
  readonly composerDockContext: IMovementComposerContext | undefined;
  readonly attackComposerContext: IAttackComposerContext | undefined;
  readonly interactivePhase: InteractivePhase | undefined;
  readonly isPlayerTurn: boolean;
  readonly canUndo: boolean;
  readonly interactiveSession:
    | (IGameplaySessionPort & IGameplaySessionIntents)
    | undefined;
  readonly sessionId: string;
  readonly playerSide: GameSide;
  readonly selectedUnit: IUnitGameState | null | undefined;
  readonly commandGate?: CommandAvailability;
  /**
   * True when the top rail renders the phase advance control. The dock then
   * leaves out its own Begin Round / Continue / End Phase / Next Turn copy.
   */
  readonly hasPhaseAdvanceControl?: boolean;
  /**
   * Units the phase queue still waits on (`unresolvedUnits.length`). Omitted
   * when the queue describes another phase than the board.
   */
  readonly pendingUnitCount?: number;
}): React.ReactElement {
  return (
    <ShellSlot id="bottom-dock" ownerId="TacticalActionDock">
      <TacticalActionDock
        ctx={actionContext}
        shellMode={shellMode}
        gmIntervention={gmIntervention}
        onAction={onAction}
        commandGate={commandGate}
        previewInputs={commandPreviewInputs}
        intentComposer={composerDockContext}
        attackComposer={attackComposerContext}
        suppressCommandIds={
          interactiveSession
            ? INTERACTIVE_SESSION_SUPPRESSED_COMMANDS
            : undefined
        }
        hidePhaseAdvance={hasPhaseAdvanceControl}
        infoText={describeDockInstruction({
          phase: actionContext.phase,
          interactivePhase,
          canAct: actionContext.canAct,
          activeUnitId: actionContext.activeUnitId,
          targetUnitId: actionContext.targetUnitId,
          shellMode,
          pendingUnitCount,
        })}
        trailingActions={
          interactiveSession ? (
            <WithdrawalTrailingActions
              interactiveSession={interactiveSession}
              sessionId={sessionId}
              playerSide={playerSide}
              selectedUnit={selectedUnit}
              isPlayerTurn={isPlayerTurn}
            />
          ) : undefined
        }
      />
      <div className="hidden" data-testid="legacy-action-bar-mount">
        <ActionBar
          phase={actionContext.phase}
          canUndo={canUndo}
          canAct={isPlayerTurn && commandGate?.available !== false}
          enterOwnedByRail={hasPhaseAdvanceControl}
          onAction={onAction}
        />
      </div>
    </ShellSlot>
  );
}
