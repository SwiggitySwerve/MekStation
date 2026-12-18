/**
 * BudgetResolver on the compact battle surface (`desktop === false`) offers
 * each legal mode as its own round effort stop, in natural effort order
 * (Walk, Run, Evade, Sprint, Jump), with a counted chevron glyph and the
 * mode's MP. The player picks by tapping a stop, by dragging left and right
 * across the stops (reversible until release; a cancelled drag picks
 * nothing), or with the arrow, Home and End keys. Nothing is picked or
 * committed automatically, and Lock In stays a separate explicit button.
 * Desktop battles use the same stops, including keyboard navigation.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-movement-intent/spec.md
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IBudgetOption } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import { BattleSurface } from '../../compactBattle/BattleSurface';
import { BudgetResolver } from '../BudgetResolver';
import { sortBudgetsByEffort } from '../effortOrder';

// jsdom has no PointerEvent, so pointerId and button would never reach React.
class TestPointerEvent extends MouseEvent {
  readonly pointerType: string;
  readonly isPrimary: boolean;
  readonly pointerId: number;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? '';
    this.isPrimary = init.isPrimary ?? false;
    this.pointerId = init.pointerId ?? 0;
  }
}
const originalPointerEvent = window.PointerEvent;
beforeAll(() => {
  window.PointerEvent = TestPointerEvent as unknown as typeof PointerEvent;
});
afterAll(() => {
  window.PointerEvent = originalPointerEvent;
});

function option(
  mode: MovementType,
  budgetMp: number,
  extra: Partial<IBudgetOption> = {},
): IBudgetOption {
  return {
    mode,
    budgetMp,
    ledgerMp: 2,
    affordable: true,
    heatGenerated: 1,
    attackerToHitModifier: 1,
    evasion: 1,
    ...extra,
  };
}

const walk = option(MovementType.Walk, 4);
const run = option(MovementType.Run, 6, { heatGenerated: 2 });
const jump = option(MovementType.Jump, 4, { heatGenerated: 4 });
const sprint = option(MovementType.Sprint, 8);
const evade = option(MovementType.Evade, 6);

function surface(desktop: boolean): React.ContextType<typeof BattleSurface> {
  const commit = document.createElement('div');
  document.body.appendChild(commit);
  return {
    desktop,
    panel: 'orders',
    hud: null,
    map: null,
    facing: null,
    menu: null,
    commit,
    inspect: () => {},
    activeId: null,
    focusedId: null,
    movementActor: null,
    canFocus: () => false,
    focusUnit: () => {},
  };
}

function Harness({
  budgets,
  desktop,
  onPick,
  onLockIn,
  initial,
}: {
  readonly budgets: readonly IBudgetOption[];
  readonly desktop: boolean;
  readonly onPick: jest.Mock;
  readonly onLockIn: jest.Mock;
  readonly initial: MovementType | null;
}): React.ReactElement {
  const [pending, setPending] = React.useState<MovementType | null>(initial);
  const [value] = React.useState(() => surface(desktop));
  return (
    <BattleSurface.Provider value={value}>
      <BudgetResolver
        affordableBudgets={budgets}
        pendingMode={pending}
        lockBlocked={false}
        onPickMode={(mode) => {
          onPick(mode);
          setPending(mode);
        }}
        onLockIn={onLockIn}
      />
    </BattleSurface.Provider>
  );
}

function renderPicker(
  budgets: readonly IBudgetOption[] = [jump, run, walk],
  { desktop = false, initial = null as MovementType | null } = {},
): { onPick: jest.Mock; onLockIn: jest.Mock; track: HTMLElement } {
  const onPick = jest.fn();
  const onLockIn = jest.fn();
  render(
    <Harness
      budgets={budgets}
      desktop={desktop}
      onPick={onPick}
      onLockIn={onLockIn}
      initial={initial}
    />,
  );
  const track = document.querySelector<HTMLElement>('[data-budget-options]');
  if (!track) throw new Error('no [data-budget-options]');
  return { onPick, onLockIn, track };
}

function stops(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[data-budget-mode]'),
  );
}

/** Lay the stops out 50px apart from x=0 so drags can hit them. */
function layOut(track: HTMLElement): void {
  stops().forEach((stop, index) => {
    stop.getBoundingClientRect = () =>
      ({
        left: index * 50,
        right: index * 50 + 44,
        width: 44,
        top: 0,
        bottom: 44,
        height: 44,
        x: index * 50,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  });
  track.setPointerCapture = jest.fn();
  track.releasePointerCapture = jest.fn();
  track.hasPointerCapture = jest.fn(() => true);
}

const centre = (index: number): number => index * 50 + 22;
const touch = { pointerType: 'touch', pointerId: 3, isPrimary: true };

afterEach(() => {
  document.body.innerHTML = '';
});

describe('sortBudgetsByEffort', () => {
  it('orders every mode by effort and keeps the input untouched', () => {
    const input = [jump, sprint, run, evade, walk];
    expect(sortBudgetsByEffort(input).map((b) => b.mode)).toEqual([
      MovementType.Walk,
      MovementType.Run,
      MovementType.Evade,
      MovementType.Sprint,
      MovementType.Jump,
    ]);
    expect(input.map((b) => b.mode)[0]).toBe(MovementType.Jump);
  });
});

describe('Compact effort stops', () => {
  it('renders individual round stops in natural order with counted chevrons and MP', () => {
    const { track } = renderPicker([jump, run, walk]);
    expect(track).toHaveAttribute('data-effort-stops');
    expect(stops().map((s) => s.dataset.budgetMode)).toEqual([
      'walk',
      'run',
      'jump',
    ]);
    const [w, r, j] = stops();
    expect(w.className).toContain('stop');
    expect(w.querySelectorAll('[data-speed-mark]')).toHaveLength(1);
    expect(r.querySelectorAll('[data-speed-mark]')).toHaveLength(2);
    expect(j.querySelectorAll('[data-speed-mark]')).toHaveLength(2);
    expect(j.querySelector('[data-speed] g')).toHaveAttribute(
      'transform',
      'rotate(-90 12 12)',
    );
    expect(w.querySelector('[data-speed]')).toHaveTextContent('4');
    expect(r.querySelector('[data-speed]')).toHaveTextContent('6');
    expect(w).toHaveAccessibleName('Walk budget 4 MP; heat +1; your fire +1');
    expect(w).toHaveAttribute('aria-pressed', 'false');
  });

  it('picks nothing until the player acts', () => {
    const { onPick, onLockIn } = renderPicker();
    expect(onPick).not.toHaveBeenCalled();
    expect(onLockIn).not.toHaveBeenCalled();
    expect(
      stops().every((s) => s.getAttribute('aria-pressed') === 'false'),
    ).toBe(true);
  });

  it('picks a tapped stop without locking in', () => {
    const { onPick, onLockIn } = renderPicker();
    fireEvent.click(screen.getByTestId('budget-option-run'));
    expect(onPick).toHaveBeenCalledWith(MovementType.Run);
    expect(screen.getByTestId('budget-option-run')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(onLockIn).not.toHaveBeenCalled();
  });

  it('drags right then back left and picks only the stop under the release', () => {
    const { onPick, onLockIn, track } = renderPicker([walk, run, jump], {
      initial: MovementType.Walk,
    });
    layOut(track);
    fireEvent.pointerDown(stops()[0], {
      ...touch,
      button: 0,
      clientX: centre(0),
    });
    fireEvent.pointerMove(track, { ...touch, clientX: centre(2) });
    expect(track).toHaveAttribute('data-effort-preview', 'jump');
    expect(stops()[2]).toHaveAttribute('data-effort-preview', 'true');
    fireEvent.pointerMove(track, { ...touch, clientX: centre(1) });
    expect(track).toHaveAttribute('data-effort-preview', 'run');
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.pointerUp(track, { ...touch, clientX: centre(1) });
    fireEvent.click(track);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(MovementType.Run);
    expect(track).not.toHaveAttribute('data-effort-preview');
    expect(onLockIn).not.toHaveBeenCalled();
  });

  it('changes speed with a vertical drag on a portrait rail and keeps the draft until release', () => {
    const { onPick, onLockIn, track } = renderPicker([walk, run, jump]);
    layOut(track);
    stops().forEach((stop, index) => {
      stop.getBoundingClientRect = () =>
        new DOMRect(271, 400 - index * 46, 44, 44);
    });
    fireEvent.pointerDown(stops()[0], {
      ...touch,
      button: 0,
      clientX: 293,
      clientY: 422,
    });
    fireEvent.pointerMove(track, { ...touch, clientX: 293, clientY: 330 });
    expect(track).toHaveAttribute('data-effort-preview', 'jump');
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.pointerUp(track, { ...touch, clientX: 293, clientY: 377 });
    expect(onPick).toHaveBeenCalledWith(MovementType.Run);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onLockIn).not.toHaveBeenCalled();
  });

  it('clamps a drag past either end to the outermost stop', () => {
    const { onPick, track } = renderPicker([walk, run, jump]);
    layOut(track);
    fireEvent.pointerDown(stops()[1], {
      ...touch,
      button: 0,
      clientX: centre(1),
    });
    fireEvent.pointerMove(track, { ...touch, clientX: 900 });
    expect(track).toHaveAttribute('data-effort-preview', 'jump');
    fireEvent.pointerMove(track, { ...touch, clientX: -300 });
    fireEvent.pointerUp(track, { ...touch, clientX: -300 });
    expect(onPick).toHaveBeenCalledWith(MovementType.Walk);
  });

  it('releasing on the mode already picked picks nothing new', () => {
    const { onPick, track } = renderPicker([walk, run], {
      initial: MovementType.Run,
    });
    layOut(track);
    fireEvent.pointerDown(stops()[1], {
      ...touch,
      button: 0,
      clientX: centre(1),
    });
    fireEvent.pointerMove(track, { ...touch, clientX: centre(0) });
    fireEvent.pointerMove(track, { ...touch, clientX: centre(1) });
    fireEvent.pointerUp(track, { ...touch, clientX: centre(1) });
    expect(onPick).not.toHaveBeenCalled();
  });

  it('a cancelled drag drops the preview and picks nothing', () => {
    const { onPick, track } = renderPicker([walk, run, jump]);
    layOut(track);
    fireEvent.pointerDown(stops()[0], {
      ...touch,
      button: 0,
      clientX: centre(0),
    });
    fireEvent.pointerMove(track, { ...touch, clientX: centre(2) });
    fireEvent.pointerCancel(track, touch);
    expect(track).not.toHaveAttribute('data-effort-preview');
    fireEvent.pointerUp(track, { ...touch, clientX: centre(2) });
    expect(onPick).not.toHaveBeenCalled();
  });

  it('a short press still acts as a tap on its stop', () => {
    const { onPick, track } = renderPicker([walk, run]);
    layOut(track);
    const r = stops()[1];
    // A mouse click lands on the element holding capture at pointerup.
    let receiver = r;
    track.setPointerCapture = () => {
      receiver = track;
    };
    r.setPointerCapture = () => {
      receiver = r;
    };
    const press = {
      ...touch,
      pointerType: 'mouse',
      button: 0,
      clientX: centre(1),
    };
    fireEvent.pointerDown(r.querySelector('svg') ?? r, press);
    fireEvent.pointerMove(receiver, { ...press, clientX: centre(1) + 2 });
    fireEvent.pointerUp(receiver, { ...press, clientX: centre(1) + 2 });
    fireEvent.click(receiver);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(MovementType.Run);
  });

  it('moves between stops with arrow, Home and End keys, picking each', () => {
    const { onPick, onLockIn } = renderPicker([walk, run, jump]);
    const [w, r, j] = stops();
    w.focus();
    fireEvent.keyDown(w, { key: 'ArrowRight' });
    expect(r).toHaveFocus();
    expect(onPick).toHaveBeenLastCalledWith(MovementType.Run);
    fireEvent.keyDown(r, { key: 'End' });
    expect(j).toHaveFocus();
    expect(onPick).toHaveBeenLastCalledWith(MovementType.Jump);
    fireEvent.keyDown(j, { key: 'ArrowRight' });
    expect(j).toHaveFocus();
    fireEvent.keyDown(j, { key: 'ArrowLeft' });
    expect(onPick).toHaveBeenLastCalledWith(MovementType.Run);
    fireEvent.keyDown(r, { key: 'Home' });
    expect(w).toHaveFocus();
    expect(onPick).toHaveBeenLastCalledWith(MovementType.Walk);
    expect(onPick).toHaveBeenCalledTimes(4);
    expect(onLockIn).not.toHaveBeenCalled();
  });

  it('keeps the forced single stop, its badge and an explicit Lock In', () => {
    const { onPick, onLockIn } = renderPicker([run]);
    expect(stops()).toHaveLength(1);
    expect(screen.getByTestId('budget-option-run')).toHaveAttribute(
      'data-budget-forced',
      'true',
    );
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('budget-option-run'));
    expect(onLockIn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('movement-lock-in-btn'));
    expect(onLockIn).toHaveBeenCalledWith(MovementType.Run);
  });

  it('keeps the zero-draft message when no mode is legal', () => {
    renderPicker([]);
    expect(stops()).toHaveLength(0);
    expect(
      screen.getByTestId('movement-budget-resolver-none'),
    ).toBeInTheDocument();
  });
});

describe('Desktop battle effort', () => {
  it('uses the same icon order and arrow-key selection as a phone', () => {
    const { track } = renderPicker([jump, run, walk], { desktop: true });
    expect(track).toHaveAttribute('data-effort-stops');
    expect(stops().map((s) => s.dataset.budgetMode)).toEqual([
      'walk',
      'run',
      'jump',
    ]);
    expect(stops()[0].querySelector('[data-speed]')).toHaveTextContent('4');
    const before = stops()[0];
    before.focus();
    fireEvent.keyDown(before, { key: 'ArrowRight' });
    expect(stops()[1]).toHaveFocus();
    expect(stops()[1]).toHaveAttribute('aria-pressed', 'true');
  });
});
