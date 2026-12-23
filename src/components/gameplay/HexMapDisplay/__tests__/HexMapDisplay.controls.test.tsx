/**
 * The map's camera toolbar: one panel of labelled groups (view, map
 * layers, camera) with a single restrained active treatment and a
 * disclosure that names the icon-only layer toggles.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';

import type { MapInteractionState } from '../useMapInteraction';

import { HexMapDisplay } from '../HexMapDisplay';
import { controlButtonClass } from '../HexMapDisplay.controlParts';
import { OverriddenBoardControls } from '../HexMapDisplay.view3dControls';
import { ZOOM_MAX, ZOOM_MIN } from '../useMapInteraction';
import { stubMapViewport } from './mapViewport.test-helpers';

const LAYER_TOGGLE_IDS = [
  'overlay-toggle-movement',
  'overlay-toggle-elevation',
  'overlay-toggle-cover',
  'overlay-toggle-arcs',
  'overlay-toggle-los',
] as const;

/** A raw hex colour in a utility class, e.g. `bg-[#10191f]/92`. */
const RAW_HEX_CLASS = /\[#[0-9a-fA-F]{3,8}\]/;

/** Every class string inside a rendered subtree, including its root. */
function classNamesIn(root: Element): string[] {
  return [root, ...Array.from(root.querySelectorAll('*'))].map(
    (el) => el.getAttribute('class') ?? '',
  );
}

/** Per-overlay hues the old column used; the toolbar has one active tone. */
const LOUD_ACTIVE_HUES = /\bbg-(blue|sky|green|rose|amber)-\d{3}\b/;

function renderMap(): void {
  render(
    <HexMapDisplay
      radius={2}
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
  });

  it('fits zoom and reset on one desktop row and packs the unnamed layer icons', () => {
    renderMap();
    fireEvent.click(screen.getByTestId('projection-tabletop'));
    expect(screen.getByRole('group', { name: 'Camera' })).toHaveClass(
      'lg:grid-cols-3',
    );
    expect(screen.getByTestId('isometric-rotation-controls')).toHaveClass(
      'lg:col-span-full',
    );
    expect(screen.getByTestId('reset-view-btn')).not.toHaveClass(
      'lg:col-span-2',
    );
    const layers = screen.getByRole('group', { name: 'Map layers' });
    expect(layers).toHaveClass('lg:grid-cols-3');
    expect(screen.getByTestId('tabletop-details-toggle')).toHaveClass(
      'lg:col-span-full',
    );
    fireEvent.click(screen.getByTestId('overlay-labels-toggle'));
    expect(layers).toHaveClass('lg:grid-cols-2');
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

  it('shows the Tabletop compass only from 360px phones up', () => {
    renderMap();
    fireEvent.click(screen.getByTestId('projection-tabletop'));
    const heading = screen.getByTestId('isometric-rotation-heading');
    const classes = heading.className.split(/\s+/);
    expect(classes).toEqual(
      expect.arrayContaining(['hidden', 'min-[360px]:flex']),
    );
    expect(within(heading).getByTestId('tabletop-compass')).toBeInTheDocument();
  });
});

/** Toolbar step; keyboard and wheel keep their own (finer) steps. */
const TOOLBAR_ZOOM_STEP = 1.2;

function renderZoomMap(): () => MapInteractionState {
  let interaction: MapInteractionState | null = null;
  render(
    <HexMapDisplay
      radius={2}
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

describe('Map camera toolbar colours', () => {
  it('draws every control from the tactical tokens, never a raw hex', () => {
    renderMap();
    fireEvent.click(screen.getByTestId('projection-toggle'));
    fireEvent.click(screen.getByTestId('overlay-toggle-los'));
    const panel = screen.getByTestId('zoom-controls');
    const classes = classNamesIn(panel);
    expect(classes.filter((c) => RAW_HEX_CLASS.test(c))).toEqual([]);
    expect(panel.className).toMatch(/\bbg-tactical-surface\/92\b/);
    expect(panel.className).toMatch(/\bborder-tactical-border\b/);
    expect(screen.getByTestId('isometric-rotation-heading').className).toMatch(
      /\btext-tactical-text-muted\b/,
    );
  });

  it('keeps idle projection-toggle clear on the palette-tinted tactical surface panel', () => {
    renderMap();
    const panel = screen.getByTestId('zoom-controls');
    const projection = screen.getByTestId('projection-toggle');

    expect(panel.className).toMatch(/\bbg-tactical-surface\/92\b/);
    expect(projection).toHaveAttribute('data-control-tone', 'idle');
    expect(
      projection.className.split(/\s+/).filter((cls) => cls.startsWith('bg-')),
    ).toEqual([]);

    fireEvent.click(projection);
    expect(projection).toHaveAttribute('data-control-tone', 'view-active');
    expect(projection.className).toMatch(/\bbg-tactical-allied\/15\b/);

    const globalsCss = fs.readFileSync(
      path.resolve(__dirname, '../../../../styles/globals.css'),
      'utf8',
    );
    expect(globalsCss).toMatch(
      /:root:where\(\[class\*='theme-'\]\):not\(\.theme-gunmetal\)\s*\{[^}]*--tactical-surface:\s*color-mix\(in oklab,\s*var\(--surface-deep\)\s*45%,\s*#10191f\);/,
    );
    expect(globalsCss).toMatch(
      /\.theme-cobalt\s*\{[^}]*--surface-deep:\s*#060e23;/,
    );
    expect(globalsCss).toMatch(
      /\.theme-petrol\s*\{[^}]*--surface-deep:\s*#071d22;/,
    );
  });

  it('keeps the 3D-view panel and hint on the tactical tokens', () => {
    render(
      <OverriddenBoardControls
        view3dToggle={{ pressed: true, onToggle: jest.fn() }}
      />,
    );
    const panel = screen.getByTestId('zoom-controls');
    expect(classNamesIn(panel).filter((c) => RAW_HEX_CLASS.test(c))).toEqual(
      [],
    );
    expect(screen.getByTestId('battle-view-3d-toggle').className).toMatch(
      /\btext-tactical-allied\b/,
    );
    expect(screen.getByTestId('battle-view-3d-overlay-hint').className).toMatch(
      /\btext-tactical-text-secondary\b/,
    );
  });
});
