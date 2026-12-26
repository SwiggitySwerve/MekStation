import React, { useEffect, useId, useRef, useState } from 'react';

import type { ICommandAmount } from '@/types/gameplay';

import { useBattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import { InlineOrderConfirmation } from '@/components/gameplay/compactBattle/InlineOrderConfirmation';
import { chosenAmount, OrderAmount } from '@/components/gameplay/OrderAmount';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';

export interface IConfirmedOrderProps {
  readonly testId: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly describedBy: string | undefined;
  /** Who may send this order; any change closes an open confirmation. */
  readonly authorityKey: string;
  readonly title: string;
  readonly body: string;
  readonly confirmLabel: string;
  /** Nothing is lost by the order, so its button does not warn. */
  readonly harmless?: boolean;
  /** Asks for a number too, which `onConfirm` gets. */
  readonly amount?: ICommandAmount;
  readonly onConfirm: (amount?: number) => void;
  /** Bar-specific trigger styling, with a 44px minimum touch target. */
  readonly triggerClassName?: string;
}

/**
 * An irreversible hosted order: the trigger only opens a confirmation, and
 * the order is sent once, from the confirm button, under the authority of
 * the render that shows it. A gate refusal or a change of actor or session
 * while open closes the dialog, so a confirmation never outlives the
 * authority it was opened under.
 */
export function ConfirmedOrder({
  testId,
  label,
  enabled,
  describedBy,
  authorityKey,
  title,
  body,
  confirmLabel,
  harmless,
  amount,
  onConfirm,
  triggerClassName,
}: IConfirmedOrderProps): React.ReactElement {
  const inline = Boolean(useBattleSurface());
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(1);
  const sent = useRef(false);
  const bodyId = useId();
  useEffect(() => setOpen(false), [enabled, authorityKey]);
  const confirm = () => {
    if (sent.current) return;
    sent.current = true;
    setOpen(false);
    if (inline) opener.current?.focus();
    if (enabled) onConfirm(chosenAmount(amount, value));
  };
  const picker = amount && (
    <OrderAmount amount={amount} value={value} onChange={setValue} />
  );
  const trigger = {
    type: 'button' as const,
    ref: opener,
    'aria-expanded': inline ? open && enabled : undefined,
    'aria-controls': inline && open && enabled ? bodyId : undefined,
    'aria-describedby': describedBy,
    disabled: !enabled,
    'data-testid': testId,
    onClick: () => {
      sent.current = false;
      setValue(amount?.max ?? 1);
      setOpen(true);
    },
  };
  return (
    <>
      {triggerClassName ? (
        <button {...trigger} data-match-action className={triggerClassName}>
          {label}
        </button>
      ) : (
        <Button {...trigger} variant="ghost">
          {label}
        </Button>
      )}
      {inline ? (
        open &&
        enabled && (
          <InlineOrderConfirmation
            id={bodyId}
            title={title}
            testId={testId}
            confirmLabel={confirmLabel}
            harmless={harmless}
            onConfirm={confirm}
            onCancel={() => {
              setOpen(false);
              opener.current?.focus();
            }}
            onDismiss={() => setOpen(false)}
          >
            {body}
            {picker}
          </InlineOrderConfirmation>
        )
      ) : (
        // The old standalone bar clips overflow. The shared battle has a scrollable details panel.
        <Dialog
          topLayer
          isOpen={open && enabled}
          onClose={() => setOpen(false)}
          title={title}
          ariaDescribedBy={bodyId}
        >
          <p id={bodyId} className="text-text-theme-primary text-sm">
            {body}
          </p>
          {picker}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              data-testid={testId + '-cancel'}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={harmless ? 'primary' : 'danger-confirm'}
              data-testid={testId + '-confirm'}
              onClick={confirm}
            >
              {confirmLabel}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
