import React from 'react';

interface SlotUnassignButtonProps {
  /** What the button takes out of the slot, for its accessible name. */
  readonly target: string;
  readonly onUnassign: () => void;
}

/**
 * The tap way to empty a selected slot. A mouse has the double-click and the
 * right-click for it, so the button shows only for a finger.
 */
export function SlotUnassignButton({
  target,
  onUnassign,
}: SlotUnassignButtonProps): React.ReactElement {
  return (
    <button
      type="button"
      aria-label={`Unassign ${target}`}
      onClick={(event) => {
        event.stopPropagation();
        onUnassign();
      }}
      // The slot answers Enter, Space and a double-click itself.
      onKeyDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      className="focus-visible:ring-accent relative z-10 -my-1.5 ml-auto hidden min-h-11 shrink-0 items-center px-3 text-sm font-semibold text-inherit underline underline-offset-4 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset pointer-coarse:inline-flex"
    >
      Unassign
    </button>
  );
}
