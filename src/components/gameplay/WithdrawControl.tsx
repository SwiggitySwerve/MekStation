import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { useBattleSurface } from './compactBattle/BattleSurface';
import {
  BattleAction,
  BattleQuestion,
  BattleRow,
  battleWindowClass,
} from './compactBattle/BattleWindow';
import mapStyles from './compactBattle/MapTools.module.css';
import { useBoardDirections } from './HexMapDisplay/BoardDirections';
import { edgeName, edgeQuarterTurns } from './HexMapDisplay/projection';
import { compactMapName } from './tabletop/labelNames';

const COMPASS = [
  { edge: 'north', label: 'North', letter: 'N' },
  { edge: 'east', label: 'East', letter: 'E' },
  { edge: 'south', label: 'South', letter: 'S' },
  { edge: 'west', label: 'West', letter: 'W' },
] as const;

export type WithdrawEdge = (typeof COMPASS)[number]['edge'];

// DOM order follows the rows of the pad. A key always picks its screen arm.
const ARMS = [
  { name: 'up', slot: 0, keys: ['ArrowUp', 'Home'] },
  { name: 'left', slot: 3, keys: ['ArrowLeft'] },
  { name: 'right', slot: 1, keys: ['ArrowRight'] },
  { name: 'down', slot: 2, keys: ['ArrowDown', 'End'] },
] as const;

function WithdrawalPad({
  selected,
  choose,
  size,
}: {
  readonly selected: WithdrawEdge | undefined;
  readonly choose: (edge: WithdrawEdge) => void;
  readonly size?: IBoardSize;
}): React.ReactElement {
  const { step = 0 } = useBoardDirections();
  // Snap the camera's yaw, independent of tilt.
  const quarter = edgeQuarterTurns(step, size);
  const at = (slot: number) => COMPASS[(((slot - quarter) % 4) + 4) % 4];
  const group = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const pad = group.current;
    if (pad?.contains(document.activeElement)) {
      pad.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({
        preventScroll: true,
      });
    }
  }, [quarter]);

  return (
    <div
      ref={group}
      className={mapStyles.withdrawCompass}
      role="radiogroup"
      aria-label="Withdrawal edge"
      data-testid="withdraw-edge-picker"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const arm = ARMS.find(({ keys }) =>
          keys.some((key) => key === event.key),
        );
        if (!arm) return;
        event.preventDefault();
        event.stopPropagation();
        choose(at(arm.slot).edge);
        event.currentTarget
          .querySelector<HTMLButtonElement>(`[data-arm="${arm.name}"]`)
          ?.focus({ preventScroll: true });
      }}
    >
      {ARMS.map(({ name: arm, slot }) => {
        const { edge } = at(slot);
        const name = edgeName(edge, size);
        const { label, letter } = COMPASS.find((c) => c.edge === name)!;
        return (
          <BattleAction
            key={arm}
            data-arm={arm}
            compass={letter}
            label={label}
            role="radio"
            aria-checked={selected === edge}
            tabIndex={(selected ?? 'north') === edge ? 0 : -1}
            onClick={() => choose(edge)}
            data-testid={`withdraw-edge-${edge}`}
          />
        );
      })}
    </div>
  );
}

const IRREVERSIBLE_NOTE = 'Withdrawal cannot be cancelled once declared.';

export interface WithdrawControlProps {
  /** Unit this control declares withdrawal for. */
  readonly unitId: string;
  /**
   * Whether the unit has already declared (or been forced into)
   * withdrawal. When `true` the picker is replaced by a static badge.
   */
  readonly isWithdrawing: boolean;
  /** The map edge a withdrawing unit has to reach, named in the badge. */
  readonly edge?: WithdrawEdge;
  /** The board, which says what its edges are called (`edgeName`). */
  readonly size?: IBoardSize;
  readonly onCancel?: () => void;
  /**
   * Declares withdrawal for `unitId` toward `edge`. Wired by the host
   * to `InteractiveSession.declareWithdrawal`.
   */
  readonly onDeclareWithdrawal: (unitId: string, edge: WithdrawEdge) => void;
}

/**
 * Choose an edge, then confirm the named direction. A declared withdrawal
 * is permanent, so its status replaces the controls.
 */
export function WithdrawControl({
  unitId,
  isWithdrawing,
  edge,
  size,
  onCancel,
  onDeclareWithdrawal,
}: WithdrawControlProps): React.ReactElement {
  const [selectedEdge, setSelectedEdge] = useState<WithdrawEdge>();
  const selectedName = selectedEdge && edgeName(selectedEdge, size);
  const unit = useBattleSurface()?.mapLabels?.get(unitId);
  const noteId = useId();
  const unitName = unit && (
    <span
      className="text-tactical-text-strong block text-xs leading-4"
      title={unit.accessible}
    >
      {compactMapName(unit)}
    </span>
  );

  if (isWithdrawing) {
    return (
      <BattleRow
        data-testid="withdraw-control"
        className={mapStyles.withdrawStatus}
      >
        <output
          className="text-tactical-primary text-center font-normal whitespace-nowrap"
          data-testid="withdraw-status"
        >
          {unitName} Withdrawing
          {edge && (
            <>
              {' '}
              <strong className="font-semibold">{edgeName(edge, size)}</strong>
            </>
          )}
        </output>
      </BattleRow>
    );
  }

  return (
    <BattleRow
      data-testid="withdraw-control"
      className={mapStyles.withdrawDecision}
    >
      <strong
        className={`col-span-2 col-start-2 row-start-1 font-semibold ${selectedEdge ? 'text-tactical-primary' : ''}`}
        aria-live="polite"
      >
        {selectedEdge ? `Withdraw ${selectedName}?` : 'Pick an exit edge'}
      </strong>
      <div
        id={noteId}
        className="col-span-2 col-start-2 row-start-3 text-xs"
        title={IRREVERSIBLE_NOTE}
        data-testid="withdraw-irreversible-note"
      >
        Cannot be undone.
      </div>
      {onCancel && (
        <BattleAction
          icon="close"
          label="Cancel withdrawal"
          className="col-start-2 row-start-2"
          data-testid="withdraw-cancel"
          onClick={onCancel}
          autoFocus
        />
      )}
      <WithdrawalPad
        selected={selectedEdge}
        choose={setSelectedEdge}
        size={size}
      />
      <BattleAction
        icon="check"
        label={
          selectedEdge
            ? `Withdraw unit toward ${selectedName} edge`
            : 'Choose an edge to withdraw'
        }
        disabled={!selectedEdge}
        tone={selectedEdge ? 'danger' : undefined}
        data-danger-confirm={selectedEdge ? true : undefined}
        className="col-start-3 row-start-2 transition-none"
        onClick={() =>
          selectedEdge && onDeclareWithdrawal(unitId, selectedEdge)
        }
        data-testid="withdraw-declare-button"
        aria-describedby={noteId}
      />
    </BattleRow>
  );
}

export interface WithdrawDisclosureProps {
  readonly unitId: string;
  readonly size?: IBoardSize;
  readonly onDeclareWithdrawal: (unitId: string, edge: WithdrawEdge) => void;
}

/**
 * The edge picker takes the place of the menu until the player answers.
 * Escape and Cancel return focus to the original button.
 */
export function WithdrawDisclosure({
  unitId,
  size,
  onDeclareWithdrawal,
}: WithdrawDisclosureProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const surface = useBattleSurface();
  const inMenu = !!surface;
  const unit = surface?.mapLabels?.get(unitId);
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);
  const openingTap = useRef<Pick<
    React.MouseEvent,
    'clientX' | 'clientY' | 'timeStamp'
  > | null>(null);

  // The pad can put an arm under the finger that opened it. Ignore a
  // double tap there, including its focus change, but never a key press.
  function repeatsOpener(event: React.MouseEvent) {
    const tap = openingTap.current;
    return (
      tap &&
      event.detail > 0 &&
      event.timeStamp - tap.timeStamp < 300 &&
      Math.hypot(event.clientX - tap.clientX, event.clientY - tap.clientY) < 12
    );
  }

  function cancel() {
    returnFocus.current = true;
    setOpen(false);
  }

  useLayoutEffect(() => {
    if (open && inMenu && surface.panel !== 'menu') setOpen(false);
    if (!open && returnFocus.current) {
      returnFocus.current = false;
      toggleRef.current?.focus();
    }
  }, [open, inMenu, surface?.panel]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  return (
    <div
      className="relative"
      ref={wrapperRef}
      data-withdraw-options={open || undefined}
      onBlur={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
    >
      <BattleAction
        ref={toggleRef}
        icon="sign-out"
        label="Withdraw unit (choose an edge)"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={({ clientX, clientY, timeStamp, detail }) => {
          openingTap.current = detail ? { clientX, clientY, timeStamp } : null;
          setOpen((value) => !value);
        }}
        onKeyDown={(event) => {
          if (open && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }
        }}
        className="text-tactical-warning"
        data-testid="withdraw-disclosure-toggle"
      />
      {open && (
        <BattleQuestion
          id={panelId}
          aria-label={
            unit ? `Declare withdrawal for ${unit.full}` : 'Declare withdrawal'
          }
          data-testid="withdraw-disclosure"
          onKeyDownCapture={() => {
            openingTap.current = null;
          }}
          onMouseDownCapture={(event) => {
            if (repeatsOpener(event)) event.preventDefault();
          }}
          onClickCapture={(event) => {
            if (repeatsOpener(event)) event.stopPropagation();
            openingTap.current = null;
          }}
          className={
            inMenu
              ? undefined
              : `${battleWindowClass} absolute right-0 bottom-full z-30 mb-2 w-max max-w-[calc(100vw-2rem)]`
          }
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            cancel();
          }}
        >
          <WithdrawControl
            unitId={unitId}
            isWithdrawing={false}
            size={size}
            onCancel={cancel}
            onDeclareWithdrawal={(id, edge) => {
              setOpen(false);
              onDeclareWithdrawal(id, edge);
            }}
          />
        </BattleQuestion>
      )}
    </div>
  );
}
