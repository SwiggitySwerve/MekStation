/**
 * Pure presentation model for the tactical command deck.
 *
 * The registry decides which commands exist and whether each may run. This
 * module only sorts them for display: orders the player can give now, orders
 * locked with a reason, and irreversible orders kept apart. It also writes
 * the one-line instruction. It adds no rules and reads no hidden state.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import type {
  CommandAvailability,
  ITacticalCommand,
  ITacticalCommandContext,
} from '@/types/gameplay';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

import { InteractivePhase } from '@/stores/useGameplayStore';
import { GamePhase } from '@/types/gameplay';

import {
  isDangerCommand,
  resolveAvailability,
} from './TacticalActionDock.commandButton';

export interface IDockCommandEntry {
  readonly command: ITacticalCommand;
  /** Availability after the surface gate is applied. */
  readonly availability: CommandAvailability;
}

export interface IDockCommandPlan {
  /** Orders shown in the row. Disabled here only when a surface gate refuses. */
  readonly orders: readonly IDockCommandEntry[];
  /** Orders the registry refuses on their own terms. Shown on demand. */
  readonly locked: readonly IDockCommandEntry[];
  /** Available irreversible orders (eject, withdraw, concede). */
  readonly risky: readonly IDockCommandEntry[];
  /** The refusing surface gate's reason, when one applies. */
  readonly gateRefusal?: string;
}

export interface IDockPlanOptions {
  /**
   * True when the host renders the phase advance elsewhere (the top rail),
   * so the dock must not show a second copy.
   */
  readonly hidePhaseAdvance: boolean;
}

/**
 * Begin Round, Continue, End Phase and Next Turn: the registry's heat-end
 * family is exactly the phase-advance set the top rail hosts.
 */
export function isPhaseAdvanceCommand(command: ITacticalCommand): boolean {
  return command.category === 'heat-end';
}

export function planDockCommands(
  commands: readonly ITacticalCommand[],
  ctx: ITacticalCommandContext,
  gate: CommandAvailability | undefined,
  options: IDockPlanOptions,
): IDockCommandPlan {
  const orders: IDockCommandEntry[] = [];
  const locked: IDockCommandEntry[] = [];
  const risky: IDockCommandEntry[] = [];

  for (const command of commands) {
    if (options.hidePhaseAdvance && isPhaseAdvanceCommand(command)) continue;
    // Sort on the command's own answer so a refusing gate does not hide
    // orders the player could otherwise give; display the gated answer.
    const own = command.availability(ctx);
    const entry: IDockCommandEntry = {
      command,
      availability: resolveAvailability(command, ctx, gate),
    };
    if (!own.available) locked.push(entry);
    else if (isDangerCommand(command)) risky.push(entry);
    else orders.push(entry);
  }

  return {
    orders,
    locked,
    risky,
    ...(gate && !gate.available ? { gateRefusal: gate.reason } : {}),
  };
}

/** Shared visible and spoken label for the locked orders disclosure. */
export function describeLockedOrders(count: number): string {
  return `${count} locked ${count === 1 ? 'order' : 'orders'}`;
}

export interface IDockInstructionInputs {
  readonly phase: GamePhase;
  readonly interactivePhase?: InteractivePhase;
  readonly canAct: boolean;
  readonly activeUnitId: string | null;
  readonly targetUnitId: string | null;
  readonly shellMode?: ShellMode;
  /**
   * Units the phase queue still waits on (`unresolvedUnits.length` from the
   * phase queue projection, the same count behind the pending badge and the
   * End Phase gate). Omitted when the host has no queue; the dock then keeps
   * its selection prompt.
   */
  readonly pendingUnitCount?: number;
  /**
   * The rail's phase-advance label in live sequenced play (`advanceLabel`
   * from turnPresentation, e.g. `Lock movement`). Omitted when unsequenced;
   * the dock then names End Phase.
   */
  readonly phaseAdvanceLabel?: string;
}

/** Instruction once the queue waits on no unit, per activation phase. */
const PHASE_COMPLETE_INSTRUCTION: Partial<Record<GamePhase, string>> = {
  [GamePhase.Movement]: 'All units have moved. End the phase to continue.',
  [GamePhase.WeaponAttack]: 'All units have acted. End the phase to continue.',
  [GamePhase.PhysicalAttack]:
    'All units have acted. End the phase to continue.',
};

/**
 * Sequenced completion copy naming the rail's own advance. Declared shots
 * resolve together only when shooting locks, so Weapon Attack says so.
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 */
const SEQUENCED_COMPLETE_INSTRUCTION: Partial<
  Record<GamePhase, (advance: string) => string>
> = {
  [GamePhase.Movement]: (advance) =>
    `All units have moved. ${advance} to continue.`,
  [GamePhase.WeaponAttack]: (advance) =>
    `All shots are declared. ${advance} to resolve them together.`,
  [GamePhase.PhysicalAttack]: (advance) =>
    `All units have acted. ${advance} to continue.`,
};

function phaseCompleteInstruction(
  phase: GamePhase,
  phaseAdvanceLabel: string | undefined,
): string | undefined {
  const sequenced = SEQUENCED_COMPLETE_INSTRUCTION[phase];
  return sequenced && phaseAdvanceLabel
    ? sequenced(phaseAdvanceLabel)
    : PHASE_COMPLETE_INSTRUCTION[phase];
}

/** One short line telling the player what the board is waiting for. */
export function describeDockInstruction({
  phase,
  interactivePhase,
  canAct,
  activeUnitId,
  targetUnitId,
  shellMode,
  pendingUnitCount,
  phaseAdvanceLabel,
}: IDockInstructionInputs): string {
  if (interactivePhase === InteractivePhase.GameOver) return 'Battle complete.';
  if (shellMode === 'replay') return 'Replay view. Orders are read-only.';
  if (shellMode === 'spectator') return 'Spectating. Orders are read-only.';
  if (interactivePhase === InteractivePhase.AITurn) {
    return 'Opponent is acting. Your orders unlock on your turn.';
  }
  if (!canAct) return 'Waiting for your turn.';
  const phaseComplete = phaseCompleteInstruction(phase, phaseAdvanceLabel);
  if (phaseComplete && pendingUnitCount === 0) {
    return phaseComplete;
  }
  switch (phase) {
    case GamePhase.Initiative:
      return 'Roll initiative to begin the round.';
    case GamePhase.Movement:
      return activeUnitId
        ? 'Plot a path on the map, then commit the move.'
        : 'Select a unit to move.';
    case GamePhase.WeaponAttack:
      if (!activeUnitId) return 'Select a unit to fire.';
      return targetUnitId
        ? 'Choose weapons, then declare the attack.'
        : 'Select a target on the map.';
    case GamePhase.PhysicalAttack:
      if (!activeUnitId) return 'Select a unit for physical attacks.';
      // Targets are chosen in the panel, not on the map, and the panel's
      // choice is not mirrored into `targetUnitId`, so the copy names the
      // panel and makes no claim about the current target.
      return 'In the Physical Attacks panel, choose a target and declare an attack, or skip this unit.';
    case GamePhase.Heat:
      return 'Heat is resolving. Continue when ready.';
    case GamePhase.End:
      return 'Turn complete. Advance to the next turn.';
    default:
      return 'Awaiting orders.';
  }
}
