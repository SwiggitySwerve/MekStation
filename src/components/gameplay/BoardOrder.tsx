/**
 * An order given in a dialog: its button on the board with the orders of the
 * unit's own gear, and its line in the orders menu.
 */
import React, { useState } from 'react';

import { BoardButton } from './BoardButton';
import { BattleOutlet } from './compactBattle/BattleSurface';
import { MapMenuOrders } from './compactBattle/MapMenu';

export function BoardOrder({
  id,
  label,
  disabled,
  dialog,
}: {
  readonly id: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly dialog: (close: () => void) => React.ReactNode;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const dialogOpen = open && !disabled;
  return (
    <>
      <BattleOutlet into="systems">
        <BoardButton
          id={id}
          label={label}
          disabled={disabled}
          dialogOpen={dialogOpen}
          onClick={() => setOpen(true)}
        />
      </BattleOutlet>
      {/* Keep the dialog nested so the button is visible before focus returns. */}
      {!disabled && (
        <>
          <MapMenuOrders items={[{ id, label, run: () => setOpen(true) }]} />
          {dialogOpen && dialog(() => setOpen(false))}
        </>
      )}
    </>
  );
}
