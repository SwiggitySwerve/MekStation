/** An order's button on the board, in the dark style of the action dock. */
import React from 'react';

import {
  GATED_BUTTON,
  ORDER_BUTTON,
} from './TacticalActionDock/TacticalActionDock.theme';

export function BoardButton({
  id,
  label,
  disabled,
  dialogOpen,
  onClick,
}: {
  readonly id: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly dialogOpen?: boolean;
  readonly onClick: React.MouseEventHandler<HTMLButtonElement>;
}): React.ReactElement {
  return (
    <button
      type="button"
      data-command-id={id}
      aria-haspopup={dialogOpen === undefined ? undefined : 'dialog'}
      // Keep the button in place for the map layout and focus return.
      style={dialogOpen ? { visibility: 'hidden' } : undefined}
      disabled={disabled}
      onClick={onClick}
      className={disabled ? GATED_BUTTON : ORDER_BUTTON}
    >
      {label}
    </button>
  );
}
