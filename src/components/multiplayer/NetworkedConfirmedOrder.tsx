import React, { useEffect, useId, useRef, useState } from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';
import type { ICommandAmount } from '@/types/gameplay';

import { useBattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import { InlineOrderConfirmation } from '@/components/gameplay/compactBattle/InlineOrderConfirmation';
import { chosenAmount, OrderAmount } from '@/components/gameplay/OrderAmount';

import {
  BattleAction,
  BattleDialog,
  useBlockingWindow,
} from '../gameplay/compactBattle/BattleWindow';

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
  readonly dangerConfirm?: boolean;
  /** Asks for a number too, which `onConfirm` gets. */
  readonly amount?: ICommandAmount;
  readonly onConfirm: (amount?: number) => void;
  /** Bar-specific trigger styling, with a 44px minimum touch target. */
  readonly icon?: AppIconName;
  /** Replace the choice row with the inline question until it closes. */
  readonly replaceInline?: boolean;
  readonly alternative?: React.ReactNode;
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
  dangerConfirm,
  amount,
  onConfirm,
  icon = 'concede',
  replaceInline,
  alternative,
}: IConfirmedOrderProps): React.ReactElement {
  const blocked = useBlockingWindow();
  const inline = Boolean(useBattleSurface()) || blocked;
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(1);
  const sent = useRef(false);
  const restoreFocus = useRef(false);
  const reviewing = open && enabled;
  const replacing = reviewing && replaceInline;
  const bodyId = useId();
  useEffect(() => setOpen(false), [enabled, authorityKey]);
  // The opener must be visible again before it can take focus.
  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      opener.current?.focus();
    }
  }, [open]);
  const close = () => {
    restoreFocus.current = true;
    setOpen(false);
  };
  const confirm = () => {
    if (sent.current) return;
    sent.current = true;
    close();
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
    hidden: replacing,
    'data-testid': testId,
    onClick: () => {
      sent.current = false;
      setValue(amount?.max ?? 1);
      setOpen(true);
    },
  };
  const question = reviewing && (
    <InlineOrderConfirmation
      id={bodyId}
      title={title}
      testId={testId}
      confirmLabel={confirmLabel}
      harmless={harmless}
      dangerConfirm={dangerConfirm}
      onConfirm={confirm}
      onCancel={close}
      onDismiss={() => setOpen(false)}
    >
      {body}
      {picker}
    </InlineOrderConfirmation>
  );
  return (
    <>
      {!replacing && alternative}
      <BattleAction
        {...trigger}
        icon={icon}
        label={label}
        data-match-action
        tone={harmless ? undefined : 'danger'}
      />
      {inline
        ? question
        : question && (
            <BattleDialog
              label={title}
              describedBy={bodyId + '-description'}
              onCancel={close}
            >
              {question}
            </BattleDialog>
          )}
    </>
  );
}
