import React, { useId } from 'react';

import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { IconButton } from '@/components/ui/IconButton';

/** The two viewers share an angle and controls. Each keeps its own step and drag sensitivity.
 * @spec docs/miniature-weapon-mounts.md
 */
export function ModelRotation({
  angle,
  step,
  label,
  rotate,
  className = '',
}: {
  readonly angle: number;
  readonly step: number;
  readonly label: string;
  readonly className?: string;
  readonly rotate: (value: number) => void;
}): React.ReactElement {
  const title = useId();
  return (
    <div
      role="group"
      aria-labelledby={title}
      className={`flex min-w-0 items-center gap-2 text-sm ${className}`}
    >
      <span id={title} className="text-text-theme-secondary">
        Rotation
      </span>
      <IconButton
        label="Rotate Left"
        icon="rotate-left"
        className="border-edge-press border"
        onClick={() => rotate(angle - step)}
      />
      <input
        type="range"
        className={
          CONTROL_HEIGHT + ' min-w-0 flex-1 cursor-pointer accent-cyan-500'
        }
        aria-label={label}
        aria-valuetext={`${angle} degrees`}
        min={0}
        max={359}
        value={angle}
        onChange={(event) => rotate(event.currentTarget.valueAsNumber)}
      />
      <span
        aria-live="polite"
        className="text-text-theme-primary w-10 text-center tabular-nums"
      >
        {angle}°
      </span>
      <IconButton
        label="Rotate Right"
        icon="rotate-right"
        className="border-edge-press border"
        onClick={() => rotate(angle + step)}
      />
    </div>
  );
}
