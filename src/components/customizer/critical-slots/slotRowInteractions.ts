import type React from 'react';

import type {
  SlotContextMenuState,
  SlotKeyState,
  SlotRemoveState,
} from './SlotInteractionTypes';

/** The remove gestures single and double slot rows share. */
export function handleSlotDoubleClick(state: SlotRemoveState): void {
  if (state.canUnassign) {
    state.onRemove();
  }
}

export function handleSlotContextMenu(
  e: React.MouseEvent,
  state: SlotContextMenuState,
): void {
  if (state.canUnassign) {
    e.preventDefault();
    state.setContextMenu({ x: e.clientX, y: e.clientY });
  }
}

export function handleSlotKeyDown(
  e: React.KeyboardEvent,
  state: SlotKeyState,
): void {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    state.onClick();
    return;
  }

  if ((e.key === 'Delete' || e.key === 'Backspace') && state.canUnassign) {
    e.preventDefault();
    state.onRemove();
  }
}
