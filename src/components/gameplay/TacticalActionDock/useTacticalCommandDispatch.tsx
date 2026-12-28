import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import type {
  ITacticalCommand,
  ITacticalCommandContext,
} from '@/types/gameplay';

import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';

import { BattleOutlet, useBattleSurface } from '../compactBattle/BattleSurface';
import { InlineOrderConfirmation } from '../compactBattle/InlineOrderConfirmation';
import { chosenAmount, OrderAmount } from '../OrderAmount';
import { SWITCH_EQUIPMENT_COMMAND } from './commands/facingCommands';
import {
  isDangerCommand,
  resolveAvailability,
} from './TacticalActionDock.commandButton';
import {
  commitTacticalCommand,
  createTacticalCommandDispatcher,
  type ITacticalCommandDispatchInputs,
  type TacticalCommandDispatcher,
} from './TacticalActionDock.dispatch';

interface IPendingCommand {
  readonly command: ITacticalCommand;
  readonly ctx: ITacticalCommandDispatchInputs['ctx'];
  readonly trigger?: HTMLButtonElement;
  /** Asked beside the unit, where its button stands. */
  readonly onBoard: boolean;
}

interface ITacticalCommandDispatchSurface {
  readonly dispatchCommand: TacticalCommandDispatcher;
  readonly confirmationDialog: React.ReactElement | null;
  readonly confirmationOpen: boolean;
}

/**
 * Whether an order asked about in `asked` still stands. An order beside the unit,
 * for its equipment or that takes it out of the battle depends only on the unit,
 * the phase and whose turn it is, so the pointer may cross the map on its way to
 * the answer. Any other order may carry the target or
 * path it was asked about, and stands only while nothing has changed.
 */
function stillStands(
  asked: ITacticalCommandContext,
  now: ITacticalCommandContext,
  unitOnly: boolean,
): boolean {
  return (
    asked === now ||
    (unitOnly &&
      asked.activeUnitId === now.activeUnitId &&
      asked.phase === now.phase &&
      asked.canAct === now.canAct)
  );
}

/** One approval boundary for dock buttons. */
export function useTacticalCommandDispatch(
  inputs: Omit<ITacticalCommandDispatchInputs, 'onConfirmCommand'>,
): ITacticalCommandDispatchSurface {
  const surface = useBattleSurface();
  const systems = useRef(surface?.systems);
  systems.current = surface?.systems;
  const [pending, setPending] = useState<IPendingCommand | null>(null);
  const [amount, setAmount] = useState(1);
  // Clear synchronously before committing: a second activation cannot reuse approval.
  const pendingRef = useRef<IPendingCommand | null>(null);
  const currentInputs = useRef(inputs);
  currentInputs.current = inputs;

  const disarm = useCallback(() => {
    pendingRef.current = null;
    setPending(null);
  }, []);

  const dismiss = useCallback(() => {
    const trigger = pendingRef.current?.trigger;
    disarm();
    if (!trigger?.isConnected) return;
    if (trigger.closest('[hidden]')) {
      // The phone restores the movement drawer on the next render.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body && trigger.isConnected)
          trigger.focus();
      });
    } else trigger.focus();
  }, [disarm]);

  const requestConfirmation = useCallback(
    (command: ITacticalCommand, trigger?: HTMLButtonElement) => {
      if (pendingRef.current) return;
      const next = {
        command,
        trigger,
        ctx: currentInputs.current.ctx,
        onBoard: systems.current?.contains(trigger ?? null) === true,
      };
      pendingRef.current = next;
      setPending(next);
      setAmount(command.confirmationAmount?.max ?? 1);
    },
    [],
  );

  const dispatchCommand = createTacticalCommandDispatcher({
    ...inputs,
    onConfirmCommand: requestConfirmation,
  });

  const leavesBattle = pending !== null && isDangerCommand(pending.command);
  const inBattleMenu = surface && leavesBattle;
  // The board hides the dock while a unit shoots, and a dialog inside it. An
  // order given beside the unit is confirmed there too.
  const askOnBoard =
    surface?.systems?.contains(pending?.trigger ?? null) === true;
  const unitOnly =
    askOnBoard ||
    leavesBattle ||
    pending?.command.id.startsWith(SWITCH_EQUIPMENT_COMMAND) === true;
  const available =
    pending !== null &&
    (!inBattleMenu || surface.panel === 'menu') &&
    // Another screen size draws the button anew: the question goes with it.
    (!pending.onBoard || askOnBoard) &&
    stillStands(pending.ctx, inputs.ctx, unitOnly) &&
    resolveAvailability(pending.command, inputs.ctx, inputs.commandGate)
      .available;

  useEffect(() => {
    if (!pendingRef.current || available) return;
    if (inBattleMenu && surface.panel !== 'menu') disarm();
    else dismiss();
  }, [available, disarm, dismiss, inBattleMenu, surface?.panel]);

  const setAsking = surface?.setAsking;
  const asking = pending !== null && askOnBoard;
  useLayoutEffect(() => {
    if (!asking || !setAsking) return;
    setAsking(true);
    return () => setAsking(false);
  }, [asking, setAsking]);

  const approve = () => {
    const request = pendingRef.current;
    if (!request) return;
    const latest = currentInputs.current;
    dismiss();
    // A pending command belongs to the context that requested it. Refuse stale
    // phase/unit/target/projection snapshots instead of applying captured payloads.
    if (!stillStands(request.ctx, latest.ctx, unitOnly)) return;
    commitTacticalCommand(
      request.command,
      latest,
      chosenAmount(request.command.confirmationAmount, amount),
    );
  };

  const label = pending?.command.label ?? '';
  const words = pending?.command.confirmationWords;
  const { title, confirm } = words ?? {
    title: `${label}?`,
    confirm: `Confirm ${label}`,
  };
  const asked = pending?.command.confirmationAmount;
  const picker = asked && (
    <OrderAmount amount={asked} value={amount} onChange={setAmount} />
  );

  const confirmationDialog =
    pending && (inBattleMenu || askOnBoard) ? (
      <BattleOutlet into={askOnBoard ? 'systems' : 'menu'}>
        <InlineOrderConfirmation
          title={title}
          confirmLabel={confirm}
          harmless={words?.harmless}
          onCancel={dismiss}
          onDismiss={disarm}
          disabled={!available}
          onConfirm={approve}
        >
          {pending.command.confirmationDetail}
          {picker}
        </InlineOrderConfirmation>
      </BattleOutlet>
    ) : pending ? (
      <Dialog
        isOpen
        onClose={dismiss}
        title={title}
        footer={
          <>
            <Button variant="secondary" onClick={dismiss}>
              Cancel
            </Button>
            <Button disabled={!available} onClick={approve}>
              {confirm}
            </Button>
          </>
        }
      >
        {pending.command.confirmationDetail && (
          <p>{pending.command.confirmationDetail}</p>
        )}
        {picker}
        {!words && <p>Confirm {label.toLowerCase()}?</p>}
      </Dialog>
    ) : null;

  return {
    dispatchCommand,
    confirmationDialog,
    confirmationOpen: pending !== null,
  };
}
