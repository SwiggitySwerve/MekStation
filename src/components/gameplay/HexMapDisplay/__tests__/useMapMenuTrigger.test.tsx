/** The orders-menu trigger, on a small host that marks hexes as the map does. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import {
  Facing,
  GameSide,
  TokenUnitType,
  type IHexCoordinate,
  type IUnitToken,
} from '@/types/gameplay';

import {
  LONG_PRESS_MS,
  type MapPick,
  useMapMenuTrigger,
} from '../useMapMenuTrigger';
import { installTestPointerEvent } from './pointerEvent.test-helpers';

installTestPointerEvent();
afterEach(() => jest.useRealTimers());

function token(
  unitId: string,
  position: IHexCoordinate,
  overrides: Partial<IUnitToken> = {},
): IUnitToken {
  return {
    unitId,
    name: unitId,
    side: GameSide.Opponent,
    position,
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'UNT',
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

const A = { q: 0, r: 0 };
const B = { q: 1, r: 0 };
const C = { q: 2, r: 0 };

function setup({
  tokens = [] as readonly IUnitToken[],
  cursorHex = null as IHexCoordinate | null,
} = {}) {
  const open = jest.fn();
  const click = jest.fn();
  const key = jest.fn();
  function Host(): React.ReactElement {
    const trigger = useMapMenuTrigger({ tokens, cursorHex, onMapMenu: open });
    return (
      <div {...trigger}>
        {['0,0', '1,0', '2,0'].map((hex) => (
          <button key={hex} data-hex={hex} onClick={click} onKeyDown={key}>
            {hex}
          </button>
        ))}
        <span data-testid="tabletop-label" data-unit-id="ghost">
          name
        </span>
        <button>toolbar</button>
      </div>
    );
  }
  render(<Host />);
  const hex = (at: string) => screen.getByRole('button', { name: at });
  return { open, click, key, hex };
}
const reported = (open: jest.Mock) => open.mock.calls.map((c) => c[0].unitId);

describe('right click', () => {
  it('reports the hex, the unit there and the pointer', () => {
    const { open, hex } = setup({ tokens: [token('foe', B)] });
    fireEvent.contextMenu(hex('1,0'), { clientX: 40, clientY: 50 });
    fireEvent.contextMenu(hex('0,0'), { clientX: 10, clientY: 20 });
    expect(open.mock.calls).toEqual([
      [{ hex: B, unitId: 'foe', x: 40, y: 50 }],
      [{ hex: A, unitId: null, x: 10, y: 20 }],
    ]);
  });

  it('stops the browser menu only on a hex', () => {
    const { open, hex } = setup();
    expect(fireEvent.contextMenu(hex('0,0'))).toBe(false);
    expect(fireEvent.contextMenu(hex('toolbar'))).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('puts a live visible unit before a wreck or a contact on its hex', () => {
    const wreck = token('wreck', B, { isDestroyed: true });
    const live = token('live', B);
    const contact = token('contact', C, {
      fogStatus: 'lastKnown',
      lastKnownPosition: B,
    });
    const { open, hex } = setup({ tokens: [contact, wreck, live] });
    fireEvent.contextMenu(hex('1,0'));
    expect(reported(open)).toEqual(['live']);
  });

  it('never reports a fogged unit where it really is', () => {
    const { open, hex } = setup({
      tokens: [
        token('hidden', A, { fogStatus: 'hidden' }),
        token('ghost', B, { fogStatus: 'lastKnown', lastKnownPosition: C }),
      ],
    });
    for (const at of ['0,0', '1,0', '2,0']) fireEvent.contextMenu(hex(at));
    expect(reported(open)).toEqual([null, null, 'ghost']);
  });

  it("takes a contact's name label to its last known hex", () => {
    const { open } = setup({
      tokens: [
        token('ghost', B, { fogStatus: 'lastKnown', lastKnownPosition: C }),
      ],
    });
    fireEvent.contextMenu(screen.getByText('name'));
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ hex: C, unitId: 'ghost' }),
    );
  });
});

describe('touch long press', () => {
  const finger = { pointerType: 'touch', isPrimary: true };
  const wait = (ms: number) => act(() => void jest.advanceTimersByTime(ms));
  beforeEach(() => jest.useFakeTimers());

  it('opens once the press has lasted long enough', () => {
    const { open, hex } = setup({ tokens: [token('foe', B)] });
    fireEvent.pointerDown(hex('1,0'), { ...finger, clientX: 5, clientY: 6 });
    wait(LONG_PRESS_MS - 1);
    expect(open).not.toHaveBeenCalled();
    wait(1);
    expect(open.mock.calls).toEqual([[{ hex: B, unitId: 'foe', x: 5, y: 6 }]]);
    // The browser's own long-press event must not open it again.
    expect(fireEvent.contextMenu(hex('1,0'))).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('opens once when the browser long-press event comes first', () => {
    const { open, hex } = setup();
    fireEvent.pointerDown(hex('1,0'), finger);
    fireEvent.contextMenu(hex('1,0'));
    wait(LONG_PRESS_MS);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('allows a 10 px wobble and cancels past it', () => {
    const { open, hex } = setup();
    fireEvent.pointerDown(hex('0,0'), { ...finger, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(hex('0,0'), { ...finger, clientX: 10, clientY: 0 });
    wait(LONG_PRESS_MS);
    expect(open).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(hex('0,0'), { ...finger, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(hex('0,0'), { ...finger, clientX: 8, clientY: 8 });
    wait(LONG_PRESS_MS);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it.each(['pointerUp', 'pointerCancel'] as const)(
    'does not open after an early %s',
    (end) => {
      const { open, hex } = setup();
      fireEvent.pointerDown(hex('0,0'), finger);
      fireEvent[end](hex('0,0'), finger);
      wait(LONG_PRESS_MS);
      expect(open).not.toHaveBeenCalled();
    },
  );

  it('cancels when a second finger lands', () => {
    const { open, hex } = setup();
    fireEvent.pointerDown(hex('0,0'), finger);
    fireEvent.pointerDown(hex('1,0'), { ...finger, isPrimary: false });
    wait(LONG_PRESS_MS);
    expect(open).not.toHaveBeenCalled();
  });

  it('ignores a held mouse button', () => {
    const { open, hex } = setup();
    fireEvent.pointerDown(hex('0,0'), { ...finger, pointerType: 'mouse' });
    wait(LONG_PRESS_MS);
    expect(open).not.toHaveBeenCalled();
  });

  it('swallows the click that ends a long press, and only that one', () => {
    const { click, hex } = setup();
    fireEvent.pointerDown(hex('0,0'), finger);
    wait(LONG_PRESS_MS);
    fireEvent.pointerUp(hex('0,0'), finger);
    fireEvent.click(hex('0,0'));
    expect(click).not.toHaveBeenCalled();
    fireEvent.click(hex('0,0'));
    expect(click).toHaveBeenCalledTimes(1);
  });
});

describe('keyboard', () => {
  it.each([{ key: 'ContextMenu' }, { key: 'F10', shiftKey: true }])(
    'opens $key at the cursor hex, not the focused one',
    (press) => {
      const { open, key, hex } = setup({
        tokens: [token('foe', C)],
        cursorHex: C,
      });
      expect(fireEvent.keyDown(hex('0,0'), press)).toBe(false);
      expect(open).toHaveBeenCalledWith(
        expect.objectContaining({ hex: C, unitId: 'foe' }),
      );
      expect(key).not.toHaveBeenCalled();
    },
  );

  it('leaves plain F10 alone', () => {
    const withCursor = setup({ cursorHex: A });
    expect(fireEvent.keyDown(withCursor.hex('0,0'), { key: 'F10' })).toBe(true);
    expect(withCursor.open).not.toHaveBeenCalled();
  });

  it('does nothing on the menu key without a cursor', () => {
    const { open, hex } = setup();
    expect(fireEvent.keyDown(hex('0,0'), { key: 'ContextMenu' })).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('on the one canvas of the 3D view', () => {
  function canvas() {
    const open = jest.fn();
    const pickRef: React.RefObject<MapPick | null> = {
      current: (x) => (x < 100 ? { hex: B, unitId: 'friend' } : null),
    };
    const tokens = [token('friend', B), token('foe', B)];
    function Host(): React.ReactElement {
      const trigger = useMapMenuTrigger({
        tokens,
        cursorHex: null,
        onMapMenu: open,
        pick: pickRef,
      });
      return (
        <div {...trigger}>
          <canvas data-testid="canvas" />
          <button>Rotate</button>
        </div>
      );
    }
    render(<Host />);
    return { open, at: screen.getByTestId('canvas') };
  }
  const mouse = { button: 2, pointerType: 'mouse' };

  // Linux and macOS send the menu event as the button goes down, Windows as it
  // comes up.
  it.each(['down', 'up'] as const)(
    'opens once for the unit under a right click, with the menu event at %s',
    (when) => {
      const { open, at } = canvas();
      const place = { clientX: 40, clientY: 50 };
      fireEvent.pointerDown(at, { ...mouse, ...place });
      if (when === 'down') {
        expect(fireEvent.contextMenu(at, place)).toBe(false);
        expect(open).not.toHaveBeenCalled();
      }
      fireEvent.pointerUp(at, { ...mouse, ...place });
      if (when === 'up') expect(fireEvent.contextMenu(at, place)).toBe(false);
      expect(open.mock.calls).toEqual([
        [
          {
            hex: B,
            unitId: 'friend',
            unitIds: ['foe', 'friend'],
            x: 40,
            y: 50,
          },
        ],
      ]);
    },
  );

  it('stays shut after the right button slid the board', () => {
    const { open, at } = canvas();
    fireEvent.pointerDown(at, { ...mouse, clientX: 40, clientY: 50 });
    fireEvent.pointerMove(at, { ...mouse, clientX: 60, clientY: 50 });
    fireEvent.pointerUp(at, { ...mouse, clientX: 40, clientY: 50 });
    fireEvent.contextMenu(at, { clientX: 40, clientY: 50 });
    expect(open).not.toHaveBeenCalled();
  });

  it('opens by a long press on the board, not beside it or on a button', () => {
    jest.useFakeTimers();
    const { open, at } = canvas();
    const press = (on: Element, clientX: number) => {
      fireEvent.pointerDown(on, {
        pointerType: 'touch',
        isPrimary: true,
        clientX,
        clientY: 9,
      });
      act(() => void jest.advanceTimersByTime(LONG_PRESS_MS));
      fireEvent.pointerUp(on, {
        pointerType: 'touch',
        isPrimary: true,
        clientX,
        clientY: 9,
      });
    };
    press(at, 200);
    press(screen.getByRole('button', { name: 'Rotate' }), 40);
    expect(open).not.toHaveBeenCalled();
    press(at, 40);
    expect(reported(open)).toEqual(['friend']);
  });
});
