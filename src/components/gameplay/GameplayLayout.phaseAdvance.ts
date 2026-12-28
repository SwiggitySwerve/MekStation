import { useEffect } from 'react';

import type {
  CommandAvailability,
  ITacticalCommandContext,
  TacticalActionHandler,
} from '@/types/gameplay';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

import { type GamePhase, getPhaseActions } from '@/types/gameplay';

import type {
  PhaseAdvanceControlProps,
  TacticalTurnRailProps,
} from './TacticalTurnRail';

import {
  isAnyDialogOpen,
  isInteractiveControl,
  isShortcutOwnedElsewhere,
} from './help/tacticalShortcuts';
import { resolveAvailability } from './TacticalActionDock/TacticalActionDock.commandButton';
import { isPhaseAdvanceCommand } from './TacticalActionDock/TacticalActionDock.model';
import { buildCommandRegistry } from './TacticalActionDock/useCommandRegistry';

type PhaseBlocker = TacticalTurnRailProps['projection']['blockers'][number];

interface BuildPhaseAdvanceControlParams {
  readonly actionContext: ITacticalCommandContext;
  readonly commandGate?: CommandAvailability;
  readonly shellMode: ShellMode;
  readonly phaseQueueProjection: TacticalTurnRailProps['projection'];
  readonly units: readonly { readonly id: string; readonly name: string }[];
  readonly onAction: TacticalActionHandler;
}

export function buildPhaseAdvanceControl({
  actionContext,
  commandGate,
  shellMode,
  phaseQueueProjection,
  units,
  onAction,
}: BuildPhaseAdvanceControlParams): PhaseAdvanceControlProps | undefined {
  if (shellMode !== 'combat') return undefined;

  const command = buildCommandRegistry(actionContext, shellMode).find(
    isPhaseAdvanceCommand,
  );
  if (!command) return undefined;

  const unitNames = new Map(units.map((unit) => [unit.id, unit.name]));
  const blockerReasons = phaseQueueProjection.blockers.map((blocker) =>
    phaseAdvanceBlockerReason(blocker, unitNames),
  );
  const availability = resolveAvailability(command, actionContext, commandGate);
  const disabledReason =
    commandGate?.available === false
      ? commandGate.reason
      : blockerReasons.length > 0
        ? `Resolve required actions before advancing: ${blockerReasons.join('; ')}`
        : availability.available
          ? undefined
          : availability.reason;
  const disabled = disabledReason !== undefined;

  return {
    label: command.label,
    hotkey: command.hotkey,
    disabled,
    disabledReason,
    onAdvance: () => {
      if (disabled) return;
      const result = command.commit(actionContext);
      if (result.payload === undefined) {
        onAction(result.actionId);
      } else {
        onAction(result.actionId, result.payload);
      }
    },
  };
}

/**
 * The GM tools show no phase button, so Enter off a control ends the phase
 * from here. In combat the phase button owns Enter itself.
 */
export function useGmAdvanceKey({
  enabled,
  phase,
  onAction,
}: {
  readonly enabled: boolean;
  readonly phase: GamePhase;
  readonly onAction: TacticalActionHandler;
}): void {
  const actionId = enabled
    ? getPhaseActions(phase, false).find(({ shortcut }) => shortcut === 'Enter')
        ?.id
    : undefined;
  useEffect(() => {
    if (!actionId) return;
    const advance = (event: KeyboardEvent) => {
      if (
        event.key !== 'Enter' ||
        event.repeat ||
        isShortcutOwnedElsewhere(event) ||
        // Focused summaries, radios, tabs and menus answer Enter natively.
        isInteractiveControl(event.target) ||
        isAnyDialogOpen()
      )
        return;
      event.preventDefault();
      onAction(actionId);
    };
    window.addEventListener('keydown', advance);
    return () => window.removeEventListener('keydown', advance);
  }, [actionId, onAction]);
}

function phaseAdvanceBlockerReason(
  blocker: PhaseBlocker,
  unitNames: ReadonlyMap<string, string>,
): string {
  const unitName = unitNames.get(blocker.unitId) ?? blocker.unitId;
  return `${unitName}: ${blocker.missingAction}`;
}
