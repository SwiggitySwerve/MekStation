import React from 'react';

import { useDismissibleMenu } from '../shared/useDismissibleMenu';

interface SlotContextMenuShellProps {
  x: number;
  y: number;
  menuHeight: number;
  onClose: () => void;
  children: React.ReactNode;
}

export function SlotContextMenuShell({
  x,
  y,
  menuHeight,
  onClose,
  children,
}: SlotContextMenuShellProps): React.ReactElement {
  const menuRef = useDismissibleMenu(onClose);

  return (
    <div
      ref={menuRef}
      className="bg-surface-base border-border-theme fixed z-50 min-w-[140px] rounded-lg border py-1 shadow-xl"
      style={{
        left: Math.min(x, window.innerWidth - 180),
        top: Math.min(y, window.innerHeight - menuHeight),
      }}
    >
      {children}
    </div>
  );
}
