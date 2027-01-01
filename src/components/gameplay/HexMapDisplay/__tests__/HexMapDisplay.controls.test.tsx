/**
 * The map's camera toolbar: one panel of labelled groups (view, map
 * layers, camera) with a single restrained active treatment and a
 * disclosure that names the icon-only layer toggles.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { hexagonOf } from '@/utils/gameplay/boardShape';

import type { MapInteractionState } from '../useMapInteraction';

import { HexMapDisplay } from '../HexMapDisplay';
import { controlButtonClass } from '../HexMapDisplay.controlParts';
import { ZOOM_MAX, ZOOM_MIN } from '../useMapInteraction.constants';
import { stubMapViewport } from './mapViewport.test-helpers';

const LAYER_TOGGLE_IDS = [
  'overlay-toggle-movement',
  'overlay-toggle-elevation',
  'overlay-toggle-cover',
  'overlay-toggle-arcs',
  'overlay-toggle-los',
] as const;

/** Per-overlay hues the old column used; the toolbar has one active tone. */
const LOUD_ACTIVE_HUES = /\bbg-(blue|sky|green|rose|amber)-\d{3}\b/;

function renderMap(): void {
  render(
    <HexMapDisplay
      size={hexagonOf(2)}
      tokens={[]}
      selectedHex={null}
      view3dToggle={{ pressed: false, onToggle: jest.fn() }}
    />,
  );
}

describe('Map camera toolbar', () => {
  it('groups view, layer and camera controls in one labelled panel', () => {
    renderMap();
    const panel = screen.getByTestId('zoom-controls');
    expect(panel).toHaveAttribute('role', 'group');
    expect(panel).toHaveAccessibleName('Map view controls');

    const view = within(panel).getByRole('group', { name: 'View' });
    expect(within(view).getByTestId('projection-toggle')).toBeInTheDocument();
    expect(
      within(view).getByTestId('battle-view-3d-toggle'),
    ).toBeInTheDocument();

    const layers = within(panel).getByRole('group', { name: 'Map layers' });
    for (const id of LAYER_TOGGLE_IDS) {
      expect(within(layers).getByTestId(id)).toBeInTheDocument();
    }

    const camera = within(panel).getByRole('group', { name: 'Camera' });
    for (const id of ['zoom-in-btn', 'zoom-out-btn', 'reset-view-btn']) {
      expect(within(camera).getByTestId(id)).toBeInTheDocument();
    }
    // The layer toggles stay inside the overlay-toggles region e2e reads.
    expect(
      within(screen.getByTestId('overlay-toggles')).getByTestId(
        'overlay-toggle-los',
      ),
    ).toBeInTheDocument();
  });

  it('marks every pressed layer with the same quiet tone, never a per-layer hue', () => {
    renderMap();
    for (const id of LAYER_TOGGLE_IDS) {
      const toggle = screen.getByTestId(id);
      if (toggle.getAttribute('aria-pressed') !== 'true') {
        fireEvent.click(toggle);
      }
      expect(toggle).toHaveAttribute('aria-pressed', 'true');
      expect(toggle).toHaveAttribute('data-control-tone', 'layer-active');
      expect(toggle).toHaveClass('ring-inset', 'ring-tactical-text-strong');
      expect(toggle.className).not.toMatch(LOUD_ACTIVE_HUES);
    }
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    expect(screen.getByTestId('overlay-toggle-los')).toHaveAttribute(
      'data-control-tone',
      'idle',
    );
  });

  it('discloses layer names on demand', () => {
    renderMap();
    const disclosure = screen.getByTestId('overlay-labels-toggle');
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(disclosure).toHaveAccessibleName('Show layer names');
    const layers = screen.getByRole('group', { name: 'Map layers' });
    expect(disclosure).toHaveAttribute('aria-controls', layers.id);
    expect(within(layers).queryByText('Line of sight')).toBeNull();

    fireEvent.click(disclosure);
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    expect(disclosure).toHaveAccessibleName('Hide layer names');
    for (const name of [
      'Movement',
      'Elevation',
      'Cover',
      'Firing arcs',
      'Line of sight',
    ]) {
      expect(within(layers).getByText(name)).toBeInTheDocument();
    }
    for (const toggle of within(layers).getAllByRole('button')) {
      if (toggle === disclosure) continue;
      expect(toggle).toHaveAccessibleName(toggle.textContent!.trim());
      expect(toggle).toHaveAttribute('aria-pressed');
      expect(toggle).toHaveAccessibleDescription();
    }
  });

  it('keeps the camera turns in the fixed Camera group, never the phone scroll strip', () => {
    renderMap();
    fireEvent.click(screen.getByTestId('projection-toggle'));
    // Phones scroll the view and layer groups sideways inside
    // overlay-toggles; a turn button in there can be clipped out of reach.
    const strip = screen.getByTestId('overlay-toggles');
    const camera = screen.getByRole('group', { name: 'Camera' });
    for (const id of [
      'projection-rotate-left',
      'projection-rotate-right',
      'isometric-rotation-heading',
    ]) {
      const control = screen.getByTestId(id);
      expect(camera).toContainElement(control);
      expect(strip).not.toContainElement(control);
    }
    expect(
      within(camera).getByTestId('isometric-rotation-heading'),
    ).toHaveAttribute('data-isometric-rotation-step', '0');
    expect(screen.getByTestId('projection-toggle')).toHaveAttribute(
      'data-control-tone',
      'view-active',
    );
    expect(screen.getByTestId('projection-toggle')).toHaveClass(
      'text-tactical-text-strong',
      'ring-tactical-text-strong',
      'bg-tactical-allied/15',
    );
  });

  it('keeps keyboard focus light in every camera state', () => {
    for (const tone of ['idle', 'layer-active', 'view-active'] as const) {
      const classes = controlButtonClass(tone);
      expect(classes).toContain('focus-visible:ring-tactical-text-strong');
      expect(classes).not.toContain('tactical-primary');
    }
  });

  it('keeps phone padding at 8px per side even when the root font doubles', () => {
    // src/styles/globals.css gives every <button> an unlayered 0.5rem 1rem
    // padding, which beats a layered `px-2` utility: each 44px icon grew to
    // 52px and pushed Reset off a 320px screen. Only the important phone
    // utility wins. Relative padding also doubles at 200% text, so Firefox
    // overflows the 44px face by 4px with the 20px View icon centered.
    // The browser checks this geometry in e2e/guided-battle.spec.ts.
    for (const tone of ['idle', 'layer-active', 'view-active'] as const) {
      const classes = controlButtonClass(tone).split(/\s+/);
      expect(classes).toEqual(
        expect.arrayContaining([
          'max-lg:px-[8px]!',
          'min-h-[44px]',
          'min-w-[44px]',
          'text-xs',
        ]),
      );
    }

    renderMap();
    fireEvent.click(screen.getByTestId('projection-tabletop'));
    const buttons = within(screen.getByTestId('zoom-controls')).getAllByRole(
      'button',
    );
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button.className.split(/\s+/)).toContain('max-lg:px-[8px]!');
    }
  });
});

/** Toolbar step; keyboard and wheel keep their own (finer) steps. */
const TOOLBAR_ZOOM_STEP = 1.2;

function renderZoomMap(): () => MapInteractionState {
  let interaction: MapInteractionState | null = null;
  render(
    <HexMapDisplay
      size={hexagonOf(2)}
      tokens={[]}
      selectedHex={null}
      onInteractionReady={(next) => {
        interaction = next;
      }}
    />,
  );
  stubMapViewport(400, 400);
  return () => {
    if (!interaction) throw new Error('Expected map interaction state');
    return interaction;
  };
}

/** A real two-finger pinch from 100px apart to `endGap` px apart. */
function pinchTo(endGap: number): void {
  const grid = screen.getByTestId('hex-grid');
  fireEvent.touchStart(grid, {
    touches: [
      { clientX: 100, clientY: 100 },
      { clientX: 200, clientY: 100 },
    ],
  });
  fireEvent.touchMove(grid, {
    touches: [
      { clientX: 100, clientY: 100 },
      { clientX: 100 + endGap, clientY: 100 },
    ],
  });
  fireEvent.touchEnd(grid);
}

describe('Map camera toolbar zoom', () => {
  it('steps zoom by the toolbar factor in each direction', () => {
    const getInteraction = renderZoomMap();
    expect(getInteraction().zoom).toBe(1);
    fireEvent.click(screen.getByTestId('zoom-in-btn'));
    expect(getInteraction().zoom).toBeCloseTo(TOOLBAR_ZOOM_STEP);
    fireEvent.click(screen.getByTestId('zoom-out-btn'));
    expect(getInteraction().zoom).toBeCloseTo(1);
    fireEvent.click(screen.getByTestId('zoom-out-btn'));
    expect(getInteraction().zoom).toBeCloseTo(1 / TOOLBAR_ZOOM_STEP);
  });

  it('never zooms out when Zoom in follows a pinch to the closest limit', () => {
    const getInteraction = renderZoomMap();
    pinchTo(400);
    expect(getInteraction().zoom).toBe(ZOOM_MAX);

    fireEvent.click(screen.getByTestId('zoom-in-btn'));
    expect(getInteraction().zoom).toBe(ZOOM_MAX);
    fireEvent.click(screen.getByTestId('zoom-out-btn'));
    expect(getInteraction().zoom).toBeCloseTo(ZOOM_MAX / TOOLBAR_ZOOM_STEP);
  });

  it('never zooms in when Zoom out follows a pinch to the farthest limit', () => {
    const getInteraction = renderZoomMap();
    pinchTo(5);
    expect(getInteraction().zoom).toBe(ZOOM_MIN);

    fireEvent.click(screen.getByTestId('zoom-out-btn'));
    expect(getInteraction().zoom).toBe(ZOOM_MIN);
    fireEvent.click(screen.getByTestId('zoom-in-btn'));
    expect(getInteraction().zoom).toBeCloseTo(ZOOM_MIN * TOOLBAR_ZOOM_STEP);
  });

  it('never lets the buttons carry zoom past a limit the keys then step back from', () => {
    const getInteraction = renderZoomMap();
    for (let i = 0; i < 12; i += 1) {
      fireEvent.click(screen.getByTestId('zoom-in-btn'));
    }
    expect(getInteraction().zoom).toBe(ZOOM_MAX);
    // A keyboard zoom-in step from here must not move the camera out.
    act(() => getInteraction().zoomBy(1.1));
    expect(getInteraction().zoom).toBe(ZOOM_MAX);

    for (let i = 0; i < 20; i += 1) {
      fireEvent.click(screen.getByTestId('zoom-out-btn'));
    }
    expect(getInteraction().zoom).toBe(ZOOM_MIN);
    act(() => getInteraction().zoomBy(1 / 1.1));
    expect(getInteraction().zoom).toBe(ZOOM_MIN);
  });
});
