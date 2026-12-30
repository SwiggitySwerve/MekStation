import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

interface IShotRollProps {
  readonly value: string;
  /** The map supplies the outcome colour. The button inherits its text colour. */
  readonly ink?: string;
}

/** The button announces the comparison once. Its map copy is decorative. */
export function ShotRoll({
  value,
  ink,
}: IShotRollProps): React.ReactElement | null {
  if (!value) return null;
  const die = <AppIcon name="roll" size="inline" />;
  if (!ink)
    return (
      <>
        {die}
        {value}
      </>
    );

  // Leave the outcome mark at the left of the 78px badge and fit even
  // two double-digit numbers between the die and the rounded right edge.
  return (
    <g color={ink}>
      <g transform="translate(-22 -8)">{die}</g>
      <text
        x={15}
        dominantBaseline="central"
        textAnchor="middle"
        textLength={value.length > 6 ? 40 : undefined}
        lengthAdjust="spacingAndGlyphs"
        fontSize={12}
        fontWeight={700}
        stroke="none"
        fill="currentColor"
      >
        {value}
      </text>
    </g>
  );
}
