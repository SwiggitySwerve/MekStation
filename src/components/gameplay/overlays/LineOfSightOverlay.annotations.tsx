/**
 * Blocker annotation icons for the LOS overlay, drawn upright on the lifted
 * cell centre in the tabletop camera.
 */
import React from 'react';

import type { ITabletopOverlayProjection } from '@/components/gameplay/HexMapDisplay/Overlays.tabletopAnchor';
import type { LOSBlockerMetadata } from '@/utils/overlays/losClassifier';

import {
  OverlayUpright,
  overlayHexCenter,
} from '@/components/gameplay/HexMapDisplay/Overlays.tabletopAnchor';

interface BlockerIconProps {
  readonly annotation: LOSBlockerMetadata;
  readonly projection: ITabletopOverlayProjection | null;
}

function CoverIcon({
  annotation,
  projection,
}: BlockerIconProps): React.ReactElement {
  const key = `${annotation.coord.q},${annotation.coord.r}`;

  return (
    <g
      data-testid={`los-annotation-cover-${key}`}
      data-icon="cover"
      aria-label={annotation.title}
    >
      <title>{annotation.title}</title>
      <OverlayUpright
        projection={projection}
        anchor={overlayHexCenter(projection, annotation.coord)}
      >
        {({ x, y }) => (
          <>
            <path
              d={`M ${x} ${y - 12} L ${x - 10} ${y - 5} L ${x - 8} ${y + 8} Q ${x} ${y + 14} ${x + 8} ${y + 8} L ${x + 10} ${y - 5} Z`}
              fill="#fef3c7"
              stroke="#92400e"
              strokeWidth={1.5}
            />
            <line
              x1={x - 6}
              y1={y}
              x2={x + 6}
              y2={y}
              stroke="#92400e"
              strokeWidth={2}
              strokeLinecap="round"
            />
          </>
        )}
      </OverlayUpright>
    </g>
  );
}

function WallIcon({
  annotation,
  projection,
}: BlockerIconProps): React.ReactElement {
  const key = `${annotation.coord.q},${annotation.coord.r}`;

  return (
    <g
      data-testid={`los-annotation-wall-${key}`}
      data-icon="wall"
      aria-label={annotation.title}
    >
      <title>{annotation.title}</title>
      <OverlayUpright
        projection={projection}
        anchor={overlayHexCenter(projection, annotation.coord)}
      >
        {({ x, y }) => (
          <>
            <rect
              x={x - 11}
              y={y - 10}
              width={22}
              height={20}
              rx={2}
              fill="#fee2e2"
              stroke="#991b1b"
              strokeWidth={1.5}
            />
            <line
              x1={x - 11}
              y1={y - 3}
              x2={x + 11}
              y2={y - 3}
              stroke="#991b1b"
            />
            <line
              x1={x - 11}
              y1={y + 4}
              x2={x + 11}
              y2={y + 4}
              stroke="#991b1b"
            />
            <line
              x1={x - 3}
              y1={y - 10}
              x2={x - 3}
              y2={y - 3}
              stroke="#991b1b"
            />
            <line
              x1={x + 5}
              y1={y - 3}
              x2={x + 5}
              y2={y + 4}
              stroke="#991b1b"
            />
            <line
              x1={x - 4}
              y1={y + 4}
              x2={x - 4}
              y2={y + 10}
              stroke="#991b1b"
            />
          </>
        )}
      </OverlayUpright>
    </g>
  );
}

export function BlockerAnnotation(props: BlockerIconProps): React.ReactElement {
  if (props.annotation.icon === 'wall') {
    return <WallIcon {...props} />;
  }

  return <CoverIcon {...props} />;
}
