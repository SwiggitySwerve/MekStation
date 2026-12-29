import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { battleRadioKey } from './compactBattle/battleRadioKey';
import { useBattleSurface } from './compactBattle/BattleSurface';
import {
  BattleAction,
  BattleQuestion,
  BattleRow,
  battleWindowClass,
} from './compactBattle/BattleWindow';

const WITHDRAW_EDGES = [
  ['west', 'arrow-left'],
  ['north', 'arrow-up'],
  ['south', 'arrow-down'],
  ['east', 'arrow-right'],
] as const;

export type WithdrawEdge = (typeof WITHDRAW_EDGES)[number][0];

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
  onCancel,
  onDeclareWithdrawal,
}: WithdrawControlProps): React.ReactElement {
  const [selectedEdge, setSelectedEdge] = useState<WithdrawEdge>('north');
  const edges = useRef<(HTMLButtonElement | null)[]>([]);
  const noteId = useId();
  const inMenu = !!useBattleSurface();

  if (isWithdrawing) {
    return (
      <BattleRow data-testid="withdraw-control">
        <AppIcon name="sign-out" size="inline" />
        <span
          className="text-tactical-primary font-normal"
          data-testid="withdraw-status"
        >
          {edge ? (
            <>
              Withdrawing to <span className="capitalize">{edge}</span> Edge
            </>
          ) : (
            'Withdrawing'
          )}
        </span>
      </BattleRow>
    );
  }

  return (
    <div data-testid="withdraw-control">
      <div
        className="flex justify-between"
        role="radiogroup"
        aria-label="Withdrawal edge"
        data-testid="withdraw-edge-picker"
      >
        {WITHDRAW_EDGES.map(([edge, icon], index) => (
          <BattleAction
            key={edge}
            ref={(element) => {
              edges.current[index] = element;
            }}
            icon={icon}
            label={edge.charAt(0).toUpperCase() + edge.slice(1)}
            role="radio"
            aria-checked={selectedEdge === edge}
            tabIndex={selectedEdge === edge ? 0 : -1}
            onClick={() => setSelectedEdge(edge)}
            onKeyDown={(event) =>
              battleRadioKey(event, index, WITHDRAW_EDGES.length, (next) => {
                setSelectedEdge(WITHDRAW_EDGES[next][0]);
                edges.current[next]?.focus({ preventScroll: true });
              })
            }
            data-testid={`withdraw-edge-${edge}`}
            className={
              inMenu
                ? undefined
                : 'aria-checked:border-tactical-text-strong border border-transparent'
            }
          />
        ))}
      </div>
      <BattleRow>
        <span>
          <strong className="block font-semibold">
            Withdraw {selectedEdge}?
          </strong>
          <span
            id={noteId}
            title={IRREVERSIBLE_NOTE}
            className="block text-xs leading-4"
            data-testid="withdraw-irreversible-note"
          >
            Cannot be undone.
          </span>
        </span>
        {onCancel && (
          <BattleAction
            icon="close"
            label="Cancel withdrawal"
            data-testid="withdraw-cancel"
            onClick={onCancel}
            autoFocus
          />
        )}
        <BattleAction
          icon="check"
          label={`Withdraw unit toward ${selectedEdge} edge`}
          tone="danger"
          data-danger-confirm
          onClick={() => onDeclareWithdrawal(unitId, selectedEdge)}
          data-testid="withdraw-declare-button"
          aria-describedby={noteId}
        />
      </BattleRow>
    </div>
  );
}

export interface WithdrawDisclosureProps {
  readonly unitId: string;
  readonly onDeclareWithdrawal: (unitId: string, edge: WithdrawEdge) => void;
}

/**
 * The edge picker takes the place of the menu until the player answers.
 * Escape and Cancel return focus to the original button.
 */
export function WithdrawDisclosure({
  unitId,
  onDeclareWithdrawal,
}: WithdrawDisclosureProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const surface = useBattleSurface();
  const inMenu = !!surface;
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);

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
        onClick={() => setOpen((value) => !value)}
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
          aria-label="Declare withdrawal"
          data-testid="withdraw-disclosure"
          className={
            inMenu
              ? undefined
              : `${battleWindowClass} absolute right-0 bottom-full z-30 mb-2 w-[min(18rem,calc(100vw-2rem))] p-3`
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
