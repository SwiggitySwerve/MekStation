/**
 * The directional pad of the shared battle surface. Up and down walk one hex
 * ahead or back, left and right turn the unit, and
 * the middle shows the facing: its hex, map-north tick and arrow
 * follow the board's camera step and foreshortening. Pressing it folds the pad
 * to that one 44px button. The arrow keys work the pad while it has focus, and
 * Escape folds it. The host portals and positions the root; it stays in flow.
 */
import React, { useEffect, useId, useRef, useState } from 'react';

import type { Facing } from '@/types/gameplay';

import { FACING_LABELS } from '@/components/gameplay/FacingPicker.model';
import { useTabletopProjection } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import {
  rotateFacingClockwise,
  rotateFacingCounterClockwise,
} from '@/utils/gameplay/unitPosition';

import type { IMovementSteps } from '../battleMovement/useIntentComposerMap';

import { battleWindowClass } from '../compactBattle/BattleWindow';
import { CompactFacingGlyphIcon } from './CompactFacingGlyphIcon';

export interface CompactFacingBubbleProps {
  readonly anchorKey: string;
  readonly label: string;
  /** Shown with the label beside the bubble; without it only the bubble shows. */
  readonly note?: string;
  /** Takes back the order the note is about. */
  readonly onCancel?: () => void;
  readonly selected: Facing;
  readonly onSelect: (facing: Facing) => void;
  readonly steps?: IMovementSteps;
  /** Keep the middle in place when the player folds the outer buttons. */
  readonly padInPlace?: boolean;
  /** Host-owned open state; a bare fixture may omit both. */
  readonly turning?: boolean;
  readonly toggleTurning?: () => void;
}

const ROOT_CLASS =
  'relative w-max text-xs font-semibold [&>button]:pointer-events-auto';

/** A cross of 44px squares. The board shows, and takes taps, in the corners. */
const PAD_CLASS =
  'pointer-events-none grid grid-cols-[repeat(3,44px)] grid-rows-[repeat(3,44px)] gap-0.5';

const BUBBLE_CLASS =
  'grid size-11 shrink-0 touch-manipulation place-items-center p-0! text-tactical-text-strong';

function PadButton({
  name,
  icon,
  place,
  testId,
  mirrored = false,
  blocked = false,
  onPress,
}: {
  readonly name: string;
  readonly icon: AppIconName;
  readonly place: string;
  readonly testId?: string;
  readonly mirrored?: boolean;
  /** It keeps the keyboard's place, so the pad stays under the player's hand. */
  readonly blocked?: boolean;
  readonly onPress: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      className={`${BUBBLE_CLASS} ${place} ${blocked ? 'cursor-not-allowed' : ''}`}
      aria-label={name}
      title={blocked ? `${name}: no room or movement left` : name}
      aria-disabled={blocked || undefined}
      data-testid={testId}
      onClick={blocked ? undefined : onPress}
    >
      <AppIcon
        name={icon}
        className={`size-6 ${mirrored ? '-scale-x-100' : ''} ${blocked ? 'opacity-35' : ''}`}
      />
    </button>
  );
}

export function CompactFacingBubble({
  anchorKey,
  label,
  note,
  onCancel,
  selected,
  onSelect,
  steps,
  padInPlace,
  turning: hostTurning,
  toggleTurning: hostToggle,
}: CompactFacingBubbleProps): React.ReactElement {
  const rotationStep = useTabletopProjection()?.rotationStep;
  const [localTurning, setLocalTurning] = useState(false);
  const hosted = hostToggle !== undefined;
  const turning = hosted ? hostTurning === true : localTurning;
  const grid = turning || padInPlace;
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
    const press = {
      ArrowLeft: turnLeft,
      ArrowRight: turnRight,
      ArrowUp: steps && (() => steps.take('forward')),
      ArrowDown: steps && (() => steps.take('backward')),
    }[e.key];
    if (press) {
      e.preventDefault();
      e.stopPropagation();
      press();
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
      className={`${ROOT_CLASS} ${grid ? PAD_CLASS : 'flex'}`}
      data-pad={grid || undefined}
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
      {note && (
        <span
          className={`${battleWindowClass} text-tactical-text-strong-strong pointer-events-auto absolute right-0 bottom-full mb-1 flex items-center pl-2 leading-4 whitespace-nowrap [@container_battle_(orientation:portrait)]:right-full [@container_battle_(orientation:portrait)]:bottom-0 [@container_battle_(orientation:portrait)]:mr-1 [@container_battle_(orientation:portrait)]:mb-0`}
          data-testid="prone-turn-note"
        >
          <span role="status">
            <span className="block">{label}</span>
            <span className="text-tactical-primary block tabular-nums">
              {note}
            </span>
          </span>
          <button
            type="button"
            className="focus-visible:ring-tactical-primary/80 grid size-11 shrink-0 place-items-center focus-visible:ring-2 focus-visible:outline-none"
            aria-label={`Cancel ${label}`}
            title={`Cancel ${label}`}
            onClick={onCancel}
          >
            <AppIcon name="close" size="inline" />
          </button>
        </span>
      )}
      <span className="sr-only" data-testid="facing-picker-selection">
        {FACING_LABELS[selected]}
      </span>
      <button
        ref={triggerRef}
        type="button"
        className={`${BUBBLE_CLASS} ${grid ? 'col-start-2 row-start-2' : ''}`}
        aria-label={name}
        title={`${name}. ${turning ? 'Click to fold the pad' : 'Click to open the pad'}`}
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
        <div
          id={turnsId}
          className="contents [&>button]:pointer-events-auto"
          data-testid="direction-pad"
        >
          {steps && (
            <>
              <PadButton
                name="Step forward"
                icon="arrow-up"
                testId="step-forward"
                place="col-start-2 row-start-1"
                blocked={!steps.can.forward}
                onPress={() => steps.take('forward')}
              />
              <PadButton
                name="Step backward"
                icon="arrow-down"
                testId="step-backward"
                place="col-start-2 row-start-3"
                blocked={!steps.can.backward}
                onPress={() => steps.take('backward')}
              />
            </>
          )}
          <PadButton
            name="Turn left"
            icon="turn"
            mirrored
            place="col-start-1 row-start-2"
            onPress={turnLeft}
          />
          <PadButton
            name="Turn right"
            icon="turn"
            place="col-start-3 row-start-2"
            onPress={turnRight}
          />
        </div>
      )}
    </div>
  );
}
