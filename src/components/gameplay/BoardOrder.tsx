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
  return (
    <>
      <BattleOutlet into="systems">
        <BoardButton
          id={id}
          label={label}
          disabled={disabled}
          onClick={() => setOpen(true)}
        />
      </BattleOutlet>
      {!disabled && (
        <>
          <MapMenuOrders items={[{ id, label, run: () => setOpen(true) }]} />
          {open && dialog(() => setOpen(false))}
        </>
      )}
    </>
  );
}
