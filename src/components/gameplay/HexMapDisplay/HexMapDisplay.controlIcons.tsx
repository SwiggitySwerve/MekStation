import React from 'react';

import { SvgIcon, type IconSize } from '@/components/ui/SvgIcon';

interface ControlIconProps {
  readonly children: React.ReactNode;
  readonly size?: IconSize;
}

function ControlIcon({
  children,
  size = 'control',
}: ControlIconProps): React.ReactElement {
  return (
    <SvgIcon
      size={size}
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </SvgIcon>
  );
}

export function IsometricIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="M12 3 21 8 12 13 3 8 12 3Z" />
      <path d="M21 8v7l-9 6-9-6V8" />
      <path d="M12 13v8" />
    </ControlIcon>
  );
}

export function TopDownIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="M12 3 20 7.5v9L12 21 4 16.5v-9L12 3Z" />
      <path d="M8 8.5h8" />
      <path d="M8 12h8" />
      <path d="M8 15.5h8" />
    </ControlIcon>
  );
}

export function RotateLeftIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="M9 7H4V2" />
      <path d="M4.6 7.8A8 8 0 1 1 6 18.5" />
    </ControlIcon>
  );
}

export function RotateRightIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="M15 7h5V2" />
      <path d="M19.4 7.8A8 8 0 1 0 18 18.5" />
    </ControlIcon>
  );
}

// Map layer icons: one bold silhouette each, with at least 3 units between
// strokes, so they stay readable at the 18-20px toolbar size.

/** A path leaving a unit's hex: movement cost. */
export function MovementIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <circle cx={6} cy={18} r={2.5} />
      <path d="M8 16 18 6" />
      <path d="M11 6h7v7" />
    </ControlIcon>
  );
}

/** The bright lower half follows the same three edges as the board. */
export function CoverIcon({
  size,
}: { readonly size?: IconSize } = {}): React.ReactElement {
  return (
    <ControlIcon size={size}>
      <path d="M2 12 7 3h10l5 9" opacity=".45" />
      <path d="M2 12 7 21h10l5-9" style={{ strokeWidth: 3 }} />
    </ControlIcon>
  );
}

export function TerrainIcon({
  size,
}: { readonly size?: IconSize } = {}): React.ReactElement {
  return (
    <ControlIcon size={size}>
      <path d="M1.7 19 9 5.7 13 13l3.5-6L23 19Z" />
      <path d="m6.5 10.4 2.3 1.2 2.6-1.5M13 13l1.4 2.4" />
    </ControlIcon>
  );
}

export function ElevationIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="M4 19.5h5V15h5v-4.5h6M8 12.5v-8M5 7.5l3-3 3 3" />
    </ControlIcon>
  );
}

/** A wedge spreading from the unit: firing arc. */
export function FiringArcIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="M12 21 4.5 8a15 15 0 0 1 15 0L12 21Z" />
    </ControlIcon>
  );
}

/** An eye: line of sight. */
export function LosIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx={12} cy={12} r={3} />
    </ControlIcon>
  );
}

/** A flag: scenario objectives. */
export function ObjectivesIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="M5 21V3" />
      <path d="M5 4h13l-3.5 4.5L18 13H5" />
    </ControlIcon>
  );
}

/** A transmitter with two rings: sensor range. */
export function SensorsIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <circle cx={12} cy={12} r={2} />
      <path d="M7.8 7.8a6 6 0 0 0 0 8.4" />
      <path d="M16.2 16.2a6 6 0 0 0 0-8.4" />
      <path d="M4.9 4.9a10 10 0 0 0 0 14.2" />
      <path d="M19.1 19.1a10 10 0 0 0 0-14.2" />
    </ControlIcon>
  );
}

export function ZoomInIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <circle cx={10.5} cy={10.5} r={5.5} />
      <path d="M10.5 8v5" />
      <path d="M8 10.5h5" />
      <path d="M15 15l5 5" />
    </ControlIcon>
  );
}

export function ZoomOutIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <circle cx={10.5} cy={10.5} r={5.5} />
      <path d="M8 10.5h5" />
      <path d="M15 15l5 5" />
    </ControlIcon>
  );
}

export function ResetViewIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="M4 12a8 8 0 1 0 2.4-5.7" />
      <path d="M4 4v6h6" />
      <path d="M12 9v6" />
      <path d="M9 12h6" />
    </ControlIcon>
  );
}

export function LayersIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="m3 8 9-5 9 5-9 5-9-5Z" />
      <path d="m3 12 9 5 9-5M3 16l9 5 9-5" />
    </ControlIcon>
  );
}

export function LayerNamesIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="M4 6h2" />
      <path d="M9 6h11" />
      <path d="M4 12h2" />
      <path d="M9 12h11" />
      <path d="M4 18h2" />
      <path d="M9 18h7" />
    </ControlIcon>
  );
}

export function CameraIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="M3 7h4l2-3h6l2 3h4v13H3Z" />
      <circle cx={12} cy={13} r={4} />
    </ControlIcon>
  );
}

export function OrbitIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <circle cx={12} cy={12} r={7} />
      <ellipse cx={12} cy={12} rx={11} ry={3} transform="rotate(-33 12 12)" />
    </ControlIcon>
  );
}

export function MinimapIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <rect
        x="11"
        y="11"
        width="8"
        height="6"
        rx="1"
        fill="currentColor"
        stroke="none"
      />
    </ControlIcon>
  );
}

export function FoldedMapIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="m2 5 7-2 6 2 7-2v16l-7 2-6-2-7 2V5ZM9 3v16m6-14v16" />
    </ControlIcon>
  );
}

export function PinLayerRailIcon(): React.ReactElement {
  return (
    <ControlIcon>
      <path d="m9 4 11 11m-9-9-4 5-4 1 9 9 1-4 5-4M7.5 16.5 3 21" />
    </ControlIcon>
  );
}
