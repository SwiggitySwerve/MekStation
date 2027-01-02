/**
 * A touch tap on a hex keeps the independently enabled LOS overlay on the
 * tapped hex instead of clearing it with the hover, so the LOS layer is
 * usable without a mouse. Mouse clicks, layer-off and a change of acting
 * unit keep clearing it, and the tap still reaches the normal order handler.
 * Only a touch press on this map pins: a touch elsewhere or on another
 * map, a cancelled press and a later keyboard activation never do.
 */
import { within } from '@testing-library/react';

import type { IUnitToken } from '@/types/gameplay';

import { hexagonOf } from '@/utils/gameplay/boardShape';

import type { HexMapDisplayProps } from '../HexMapDisplay.types';

import {
  GameSide,
  HexMapDisplay,
  fireEvent,
  makeCombatState,
  makeToken,
  render,
  screen,
} from './HexMapDisplay.combatProjection.test-helpers';
import { installTestPointerEvent } from './pointerEvent.test-helpers';

installTestPointerEvent();

const combatState = makeCombatState({
  alpha: { side: GameSide.Player, position: { q: 0, r: 0 } },
  bravo: { side: GameSide.Player, position: { q: -2, r: 0 } },
});

function tokens(selected: 'alpha' | 'bravo'): IUnitToken[] {
  return [
    makeToken({
      unitId: 'alpha',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      isSelected: selected === 'alpha',
    }),
    makeToken({
      unitId: 'bravo',
      side: GameSide.Player,
      position: { q: -2, r: 0 },
      isSelected: selected === 'bravo',
    }),
  ];
}

function renderMap(
  onHexClick = jest.fn(),
  projectionMode?: HexMapDisplayProps['projectionMode'],
) {
  const view = render(
    <HexMapDisplay
      mapId="touch-los"
      size={hexagonOf(4)}
      tokens={tokens('alpha')}
      selectedHex={null}
      combatState={combatState}
      onHexClick={onHexClick}
      projectionMode={projectionMode}
    />,
  );
  return { ...view, onHexClick };
}

const touchPress = (target: Element | Document): void => {
  fireEvent.pointerDown(target, {
    pointerType: 'touch',
    isPrimary: true,
    button: 0,
  });
};

function tap(q: number, r: number, pointerType: 'touch' | 'mouse'): void {
  const hex = screen.getByTestId(`hex-${q}-${r}`);
  fireEvent.pointerDown(hex, { pointerType, isPrimary: true, button: 0 });
  fireEvent.mouseEnter(hex);
  fireEvent.click(hex);
}

const losTarget = (): string => {
  const line = screen.getByTestId('los-line');
  return `${line.getAttribute('x2')},${line.getAttribute('y2')}`;
};

describe('HexMapDisplay touch tap LOS', () => {
  it('keeps the LOS overlay on a touch-tapped hex and still issues the order', () => {
    const { onHexClick } = renderMap();
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    tap(3, 0, 'touch');
    expect(screen.queryByTestId('los-overlay')).not.toBeNull();
    expect(onHexClick).toHaveBeenCalledWith({ q: 3, r: 0 });
  });

  it('follows the pointer and keeps a tap in the 3D view too', () => {
    const onHexClick = jest.fn();
    const onHexHover = jest.fn();
    const hex = { q: 3, r: 0 };
    const map = (orbit: boolean) => (
      <HexMapDisplay
        mapId="touch-los"
        size={hexagonOf(4)}
        tokens={tokens('alpha')}
        selectedHex={null}
        combatState={combatState}
        onHexClick={onHexClick}
        onHexHover={onHexHover}
        boardOverride={
          orbit
            ? (shared) => (
                <div
                  data-testid="ground"
                  onMouseEnter={() => shared.onHexHover(hex)}
                  onMouseLeave={() => shared.onHexHover(null)}
                  onClick={() => shared.onHexClick(hex)}
                >
                  <svg>{shared.marks}</svg>
                </div>
              )
            : undefined
        }
      />
    );
    const { rerender } = render(map(false));
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    rerender(map(true));
    const ground = screen.getByTestId('ground');
    fireEvent.mouseEnter(ground);
    expect(within(ground).queryByTestId('los-overlay')).not.toBeNull();
    expect(onHexHover).toHaveBeenLastCalledWith(hex);
    fireEvent.mouseLeave(ground);
    expect(within(ground).queryByTestId('los-overlay')).toBeNull();
    touchPress(ground);
    fireEvent.click(ground);
    expect(within(ground).queryByTestId('los-overlay')).not.toBeNull();
    expect(onHexClick).toHaveBeenCalledWith(hex);
  });

  it('moves the LOS overlay to the next tapped hex', () => {
    renderMap();
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    tap(3, 0, 'touch');
    const first = losTarget();
    tap(0, 3, 'touch');
    expect(screen.queryByTestId('los-overlay')).not.toBeNull();
    expect(losTarget()).not.toBe(first);
  });

  it('pins a tap for the unit that acts now, not the one before it', () => {
    const { rerender } = renderMap();
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    rerender(
      <HexMapDisplay
        mapId="touch-los"
        size={hexagonOf(4)}
        tokens={tokens('bravo')}
        selectedHex={null}
        combatState={combatState}
      />,
    );
    tap(3, 0, 'touch');
    expect(screen.queryByTestId('los-overlay')).not.toBeNull();
  });

  it('still clears the overlay on a mouse click', () => {
    renderMap();
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    tap(3, 0, 'mouse');
    expect(screen.queryByTestId('los-overlay')).toBeNull();
  });

  it('never pins a tap while the LOS layer is off', () => {
    renderMap();
    tap(3, 0, 'touch');
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    expect(screen.queryByTestId('los-overlay')).toBeNull();
  });

  it('clears the tapped LOS hex when the layer is turned off', () => {
    renderMap();
    const toggle = screen.getByTestId('overlay-toggle-los');
    fireEvent.click(toggle);
    tap(3, 0, 'touch');
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(screen.queryByTestId('los-overlay')).toBeNull();
  });

  it('clears the tapped LOS hex when the acting unit changes', () => {
    const { rerender } = renderMap();
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    tap(3, 0, 'touch');
    rerender(
      <HexMapDisplay
        mapId="touch-los"
        size={hexagonOf(4)}
        tokens={tokens('bravo')}
        selectedHex={null}
        combatState={combatState}
      />,
    );
    expect(screen.queryByTestId('los-overlay')).toBeNull();
  });

  it('keeps the touch-tap pin on a raised tabletop map', () => {
    renderMap(jest.fn(), 'tabletop');
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    tap(3, 0, 'touch');
    expect(screen.queryByTestId('los-overlay')).not.toBeNull();
  });

  it('pins when the press lands on the map but the click on a hex', () => {
    renderMap();
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    touchPress(screen.getByTestId('hex-grid'));
    fireEvent.click(screen.getByTestId('hex-3-0'));
    expect(screen.queryByTestId('los-overlay')).not.toBeNull();
  });

  it('never pins after a touch elsewhere on the page', () => {
    renderMap();
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    touchPress(document.body);
    fireEvent.click(screen.getByTestId('hex-3-0'));
    expect(screen.queryByTestId('los-overlay')).toBeNull();
  });

  it('never pins after a touch on another map', () => {
    render(
      <>
        <HexMapDisplay
          mapId="touch-los-a"
          size={hexagonOf(4)}
          tokens={tokens('alpha')}
          selectedHex={null}
          combatState={combatState}
        />
        <HexMapDisplay
          mapId="touch-los-b"
          size={hexagonOf(4)}
          tokens={tokens('alpha')}
          selectedHex={null}
          combatState={combatState}
        />
      </>,
    );
    const [mapA, mapB] = screen
      .getAllByTestId('hex-map-container')
      .map((container) => within(container));
    fireEvent.click(mapA.getByTestId('overlay-toggle-los'));
    touchPress(mapB.getByTestId('hex-3-0'));
    fireEvent.click(mapA.getByTestId('hex-3-0'));
    expect(mapA.queryByTestId('los-overlay')).toBeNull();
  });

  it('never pins after the touch press is cancelled', () => {
    renderMap();
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    const hex = screen.getByTestId('hex-3-0');
    touchPress(hex);
    fireEvent.pointerCancel(hex, { pointerType: 'touch', isPrimary: true });
    fireEvent.click(hex);
    expect(screen.queryByTestId('los-overlay')).toBeNull();
  });

  it('never pins a keyboard activation after a touch press', () => {
    renderMap();
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    const hex = screen.getByTestId('hex-3-0');
    touchPress(hex);
    fireEvent.keyDown(screen.getByTestId('hex-grid'), { key: 'Enter' });
    fireEvent.click(hex);
    expect(screen.queryByTestId('los-overlay')).toBeNull();
  });

  it('drops the pin on a raised-map keyboard Enter after a touch tap', () => {
    const { onHexClick } = renderMap(jest.fn(), 'tabletop');
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    tap(3, 0, 'touch');
    const grid = screen.getByTestId('hex-grid');
    grid.focus();
    fireEvent.keyDown(grid, { key: 'ArrowUp' });
    fireEvent.keyDown(grid, { key: 'Enter' });
    expect(onHexClick).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('los-overlay')).toBeNull();
  });
});
