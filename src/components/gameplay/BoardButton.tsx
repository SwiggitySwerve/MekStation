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
  onClick,
}: {
  readonly id: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      data-command-id={id}
      disabled={disabled}
      onClick={onClick}
      className={disabled ? GATED_BUTTON : ORDER_BUTTON}
    >
      {label}
    </button>
  );
}
