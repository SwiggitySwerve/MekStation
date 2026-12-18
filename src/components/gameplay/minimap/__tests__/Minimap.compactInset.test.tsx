/**
 * The compact minimap inset: a small translucent screen-in-screen beside
 * the left rail, clear of both rails and the centred round/phase band,
 * with no text at rest, that still pans the live camera and keeps fog.
 *
 * Design: .review/guided-battle-20261216/644-cover-and-controls (#mini).
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { fireEvent, render, screen } from '@testing-library/react';

import { GameSide, TokenUnitType, type IUnitToken } from '@/types/gameplay';

import { Minimap } from '../Minimap';
import { minimapBoundsForRadius } from '../minimapGeometry';
import {
  COMPACT_INSET_BOX,
  COMPACT_INSET_GAP,
  COMPACT_INSET_LEFT,
  COMPACT_INSET_MIN_WIDTH,
  COMPACT_INSET_TOP,
  COMPACT_PHASE_BAND_HEIGHT,
  COMPACT_RAIL_WIDTH,
  compactInsetPlacement,
} from '../minimapInset';

const bounds = minimapBoundsForRadius(7);

function token(
  unitId: string,
  side: GameSide,
  extra: Partial<IUnitToken> = {},
): IUnitToken {
  return {
    unitId,
    name: unitId,
    side,
    position: { q: 0, r: 0 },
    facing: 0,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: unitId,
    unitType: TokenUnitType.Mech,
    ...extra,
  } as IUnitToken;
}

function stubBox(
  el: Element,
  rect: { left: number; top: number; width: number; height: number },
): void {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({
      ...rect,
      x: rect.left,
      y: rect.top,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe('compactInsetPlacement', () => {
  it('anchors just right of the left rail, beside the phase band, on a wide host', () => {
    const placement = compactInsetPlacement(bounds, {
      width: 900,
      height: 600,
    });
    expect(placement).not.toBeNull();
    expect(placement?.left).toBe(COMPACT_INSET_LEFT);
    expect(placement?.left).toBeGreaterThan(COMPACT_RAIL_WIDTH);
    expect(placement?.top).toBe(COMPACT_INSET_TOP);
    expect(placement?.belowPhase).toBe(false);
    expect(placement?.frame.width).toBeLessThanOrEqual(COMPACT_INSET_BOX.width);
    expect(placement?.frame.height).toBeLessThanOrEqual(
      COMPACT_INSET_BOX.height,
    );
  });

  it('keeps the board aspect inside the box, with no dead padding', () => {
    const frame = compactInsetPlacement(bounds, {
      width: 900,
      height: 600,
    })!.frame;
    expect(frame.width / frame.height).toBeCloseTo(
      bounds.width / bounds.height,
      6,
    );
  });

  it('drops below the phase line when the centred band would touch it', () => {
    const placement = compactInsetPlacement(
      bounds,
      { width: 360, height: 640 },
      220,
    );
    expect(placement?.belowPhase).toBe(true);
    expect(placement?.top).toBe(
      COMPACT_INSET_TOP + COMPACT_PHASE_BAND_HEIGHT + COMPACT_INSET_GAP,
    );
  });

  it('stays beside the band when a narrow band leaves room', () => {
    const placement = compactInsetPlacement(
      bounds,
      { width: 360, height: 640 },
      80,
    );
    expect(placement?.belowPhase).toBe(false);
  });

  it('never reaches into the right rail', () => {
    for (const width of [300, 320, 360, 414, 640, 1024]) {
      const placement = compactInsetPlacement(bounds, { width, height: 700 });
      if (!placement) continue;
      expect(placement.left + placement.frame.width).toBeLessThanOrEqual(
        width - COMPACT_RAIL_WIDTH - COMPACT_INSET_GAP,
      );
    }
  });

  it('yields when the box would be unreadably small', () => {
    expect(compactInsetPlacement(bounds, { width: 280, height: 600 })).toBe(
      null,
    );
    const smallest = compactInsetPlacement(bounds, { width: 300, height: 600 });
    expect(smallest).not.toBeNull();
    expect(
      Math.max(smallest!.frame.width, smallest!.frame.height),
    ).toBeGreaterThanOrEqual(
      (COMPACT_INSET_MIN_WIDTH * COMPACT_INSET_BOX.height) /
        COMPACT_INSET_BOX.width,
    );
  });

  it('yields on a host too short to hold it', () => {
    expect(compactInsetPlacement(bounds, { width: 900, height: 120 })).toBe(
      null,
    );
  });
});

describe('Minimap compact variant', () => {
  function renderCompact(
    tokens: readonly IUnitToken[] = [],
    onCenterAt = jest.fn(),
    zoom = 1,
    onDragPan = jest.fn(),
  ): void {
    render(
      <div data-testid="host">
        <Minimap
          radius={7}
          tokens={tokens}
          camera={{ zoom, pan: { x: 0, y: 0 } }}
          onCenterAt={onCenterAt}
          onDragPan={onDragPan}
          compact
        />
      </div>,
    );
  }

  it('renders top-left, translucent and borderless, without the desktop tray offset', () => {
    renderCompact();
    const minimap = screen.getByTestId('minimap');
    expect(minimap).toHaveAttribute('data-minimap-variant', 'compact');
    expect(minimap.style.left).toBe(`${COMPACT_INSET_LEFT}px`);
    expect(minimap.style.top).toBe(`${COMPACT_INSET_TOP}px`);
    expect(minimap.style.right).toBe('');
    expect(minimap.className).toMatch(/\bbg-tactical-surface\/60\b/);
    expect(minimap.className).not.toMatch(/\bborder\b/);
    expect(minimap.className).not.toMatch(/\bp-1\b/);
    expect(minimap.className).not.toMatch(/tactical-tray-width/);
  });

  it('shows no text at rest, even after a tap emulates hover on a contact', () => {
    renderCompact([token('ally', GameSide.Player)]);
    const minimap = screen.getByTestId('minimap');
    expect(minimap.textContent).toBe('');
    fireEvent.mouseEnter(screen.getByTestId('minimap-dot-ally'));
    expect(screen.queryByTestId('minimap-tooltip')).toBeNull();
    expect(minimap.textContent).toBe('');
  });

  it('keeps the live viewport rectangle', () => {
    renderCompact();
    expect(screen.getByTestId('minimap-viewport-rect')).toBeInTheDocument();
  });

  it('a tap off the viewport rectangle still centres the camera', () => {
    const onCenterAt = jest.fn();
    // Zoomed in, so the corner lies outside the viewport rectangle.
    renderCompact([], onCenterAt, 8);
    const svg = screen.getByTestId('minimap-svg');
    stubBox(svg, { left: 0, top: 0, width: 100, height: 100 });
    fireEvent.mouseDown(svg, { button: 0, clientX: 2, clientY: 2 });
    expect(onCenterAt).toHaveBeenCalledTimes(1);
  });

  it('pans with a touch drag, releases the pointer, and supports keyboard movement', () => {
    const pan = jest.fn();
    renderCompact([], jest.fn(), 4, pan);
    const svg = screen.getByTestId('minimap-svg');
    stubBox(svg, { left: 0, top: 0, width: 100, height: 100 });
    const send = (type: string, x: number) => {
      const event = new MouseEvent(type, {
        button: 0,
        clientX: x,
        clientY: 50,
        bubbles: true,
        cancelable: true,
      });
      Object.assign(event, {
        pointerType: 'touch',
        pointerId: 2,
        isPrimary: true,
      });
      fireEvent(svg, event);
    };
    send('pointerdown', 50);
    send('pointermove', 61);
    send('pointerup', 61);
    expect(pan).toHaveBeenCalledTimes(1);
    expect(pan.mock.calls[0][0].x).toBeGreaterThan(0);
    send('pointermove', 69);
    send('pointerup', 69);
    expect(pan).toHaveBeenCalledTimes(1);
    expect(svg).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(pan).toHaveBeenCalledTimes(2);
    expect(pan.mock.calls[1][0].x).toBeLessThan(0);
  });

  it('yields, still laid out, when it would sit on a marked host control', () => {
    const { rerender } = render(
      <div>
        <Minimap
          radius={7}
          tokens={[]}
          camera={{ zoom: 1, pan: { x: 0, y: 0 } }}
          onCenterAt={jest.fn()}
          onDragPan={jest.fn()}
          compact
          visible={false}
        />
        <div data-testid="phase" data-minimap-avoid="" />
      </div>,
    );
    const phase = screen.getByTestId('phase');
    stubBox(phase, { left: 60, top: 0, width: 200, height: 44 });
    const proto = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.dataset.testid === 'minimap') {
        return {
          left: 56,
          top: 8,
          right: 150,
          bottom: 76,
          x: 56,
          y: 8,
          width: 94,
          height: 68,
          toJSON: () => ({}),
        } as DOMRect;
      }
      return proto.call(this);
    };
    try {
      rerender(
        <div>
          <Minimap
            radius={7}
            tokens={[]}
            camera={{ zoom: 1, pan: { x: 0, y: 0 } }}
            onCenterAt={jest.fn()}
            onDragPan={jest.fn()}
            compact
          />
          <div data-testid="phase" data-minimap-avoid="" />
        </div>,
      );
      const minimap = screen.getByTestId('minimap');
      expect(minimap).toHaveAttribute('data-minimap-yielded', 'true');
      expect(minimap).toHaveAttribute('aria-hidden', 'true');
      expect(minimap.className).toMatch(/\binvisible\b/);
    } finally {
      HTMLElement.prototype.getBoundingClientRect = proto;
    }
  });

  it('leaves the desktop panel unchanged when not compact', () => {
    render(
      <Minimap
        radius={7}
        tokens={[]}
        camera={{ zoom: 1, pan: { x: 0, y: 0 } }}
        onCenterAt={jest.fn()}
        onDragPan={jest.fn()}
      />,
    );
    const minimap = screen.getByTestId('minimap');
    expect(minimap).toHaveAttribute('data-minimap-variant', 'panel');
    expect(minimap.style.right).toBe('12px');
    expect(minimap.className).toMatch(/\bbg-tactical-surface\/90\b/);
  });
});
