/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import React from 'react';

import type { Facing } from '@/types/gameplay';

import { compactFacingGlyph } from './compactFacingGlyph';

export function CompactFacingGlyphIcon({
  selected,
  rotationStep,
  testId = 'facing-picker-glyph',
}: {
  readonly testId?: string;
  readonly selected: Facing;
  readonly rotationStep: number | undefined;
}): React.ReactElement {
  const g = compactFacingGlyph(selected, rotationStep);
  return (
    <svg
      width={g.size}
      height={g.size}
      viewBox={`0 0 ${g.size} ${g.size}`}
      aria-hidden="true"
      focusable="false"
      data-testid={testId}
      data-facing={selected}
      data-step={g.step ?? undefined}
      data-heading={g.heading}
    >
      <polygon
        data-part="hex"
        points={g.outline}
        fill="none"
        className="stroke-tactical-text-strong"
        strokeOpacity={0.92}
        strokeWidth={1.25}
        strokeLinejoin="round"
      />
      <line
        data-part="north"
        {...g.north}
        className="stroke-tactical-allied"
        strokeWidth={2.25}
        strokeLinecap="round"
      />
      <line
        data-part="shaft"
        x1={g.tail.x}
        y1={g.tail.y}
        x2={g.tip.x}
        y2={g.tip.y}
        className="stroke-tactical-primary"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <polyline
        data-part="head"
        points={g.head}
        fill="none"
        className="stroke-tactical-primary"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
