/**
 * Facing control for the shared battle surface. Closed, it is one
 * transparent 44px bubble whose hex, map-north tick and arrow follow the
 * board's camera step and foreshortening. Open, Turn left and Turn right
 * bubbles grow to its left while the trigger stays rightmost. Escape and a
 * second tap close back onto the trigger; ArrowLeft / ArrowRight turn.
 * The host portals and positions the root; it stays in flow.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React, { useEffect, useId, useRef, useState } from 'react';

import type { Facing } from '@/types/gameplay';

import { FACING_LABELS } from '@/components/gameplay/FacingPicker.model';
import { useTabletopProjection } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { AppIcon } from '@/components/ui/AppIcon';
import {
  rotateFacingClockwise,
  rotateFacingCounterClockwise,
} from '@/utils/gameplay/unitPosition';

import { CompactFacingGlyphIcon } from './CompactFacingGlyphIcon';

export interface CompactFacingBubbleProps {
  readonly anchorKey: string;
  readonly label: string;
  readonly selected: Facing;
  readonly onSelect: (facing: Facing) => void;
  /** Host-owned open state; a bare fixture may omit both. */
  readonly turning?: boolean;
  readonly toggleTurning?: () => void;
}

const ROOT_CLASS =
  'pointer-events-auto flex w-max items-center gap-px text-xs font-semibold';

const BUBBLE_CLASS =
  'grid size-11 shrink-0 place-items-center rounded-full bg-transparent p-0! text-tactical-text-strong ring-1 ring-inset ring-tactical-border-strong/50 transition-colors hover:ring-tactical-text-strong/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tactical-primary/80';

const OPEN_CLASS = 'ring-tactical-primary/80';

export function CompactFacingBubble({
  anchorKey,
  label,
  selected,
  onSelect,
  turning: hostTurning,
  toggleTurning: hostToggle,
}: CompactFacingBubbleProps): React.ReactElement {
  const rotationStep = useTabletopProjection()?.rotationStep;
  const [localTurning, setLocalTurning] = useState(false);
  const hosted = hostToggle !== undefined;
  const turning = hosted ? hostTurning === true : localTurning;
  const toggle = hosted ? hostToggle : () => setLocalTurning((open) => !open);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);
  const turnsId = useId();

  // Closing from a turn bubble unmounts it; return focus to the trigger.
  const wasTurning = useRef(turning);
  useEffect(() => {
    const last = lastFocused.current;
    const active = document.activeElement;
    if (
      wasTurning.current &&
      !turning &&
      last &&
      !last.isConnected &&
      (active === null || active === document.body)
    ) {
      triggerRef.current?.focus({ preventScroll: true });
    }
    wasTurning.current = turning;
  }, [turning]);

  const turnLeft = () => onSelect(rotateFacingCounterClockwise(selected));
  const turnRight = () => onSelect(rotateFacingClockwise(selected));

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'ArrowLeft') turnLeft();
      else turnRight();
      return;
    }
    if (e.key === 'Escape' && turning) {
      e.preventDefault();
      e.stopPropagation();
      triggerRef.current?.focus({ preventScroll: true });
      toggle();
    }
  };

  const name = `${label} ${FACING_LABELS[selected]}`;

  return (
    <div
      className={ROOT_CLASS}
      role="group"
      aria-label={label}
      data-testid="facing-picker-overlay"
      data-anchor-hex={anchorKey}
      data-layout="compact-bubble"
      data-turning={String(turning)}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        lastFocused.current = e.target;
      }}
    >
      <span className="sr-only" data-testid="facing-picker-selection">
        {FACING_LABELS[selected]}
      </span>
      <button
        ref={triggerRef}
        type="button"
        className={`${BUBBLE_CLASS} order-last ${turning ? OPEN_CLASS : ''}`}
        aria-label={name}
        title={name}
        aria-expanded={turning}
        aria-controls={turning ? turnsId : undefined}
        data-testid="facing-picker-trigger"
        onClick={toggle}
      >
        <CompactFacingGlyphIcon
          selected={selected}
          rotationStep={rotationStep}
        />
      </button>
      {turning && (
        <div id={turnsId} className="flex items-center gap-px">
          <button
            type="button"
            className={BUBBLE_CLASS}
            aria-label="Turn left"
            title="Turn left"
            onClick={turnLeft}
          >
            <AppIcon name="undo" className="size-5" />
          </button>
          <button
            type="button"
            className={BUBBLE_CLASS}
            aria-label="Turn right"
            title="Turn right"
            onClick={turnRight}
          >
            <AppIcon name="redo" className="size-5" />
          </button>
        </div>
      )}
    </div>
  );
}
