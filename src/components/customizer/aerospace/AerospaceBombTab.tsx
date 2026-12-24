/** The Bombs tab of a fighter. Loading bombs is not built yet, and the tab says so. */
import React from 'react';

import { customizerStyles as cs } from '../styles';

export interface AerospaceBombTabProps {
  readOnly?: boolean;
  className?: string;
}

export function AerospaceBombTab({
  className = '',
}: AerospaceBombTabProps): React.ReactElement {
  return (
    <div
      className={`${cs.panel.main} ${className}`}
      data-testid="aerospace-bomb-tab"
    >
      <p className="text-text-theme-secondary text-sm">
        Bombs cannot be loaded here yet. The bomb bay itself is set on the
        Structure tab.
      </p>
    </div>
  );
}
