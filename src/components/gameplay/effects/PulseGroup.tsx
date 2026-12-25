import React from 'react';

import styles from './boardMotion.module.css';

/**
 * Fades its children between two opacities and back, for ever. With `active`
 * off it is a plain group, so a marker keeps its elements, and their colour
 * transitions, when its pulse starts or stops.
 */
export function PulseGroup({
  active,
  from,
  to,
  seconds,
  testId,
  children,
}: {
  readonly active: boolean;
  readonly from: number;
  readonly to: number;
  readonly seconds: number;
  readonly testId?: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  if (!active) return <g>{children}</g>;
  return (
    <g
      data-testid={testId}
      className={styles.pulse}
      style={
        {
          '--pulse-from': from,
          '--pulse-to': to,
          animationDuration: `${seconds}s`,
        } as React.CSSProperties
      }
    >
      {children}
    </g>
  );
}
