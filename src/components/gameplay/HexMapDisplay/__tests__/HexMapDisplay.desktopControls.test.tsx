/**
 * Hosts without a BattleSurface that ask for edge controls (full-window
 * hosted matches, replays) keep camera controls at the upper right, with
 * independent layer buttons stowable on the left rail or in the short-board
 * row. Every PlayableBattle, compact or full desktop, uses the round battle
 * controls instead: fullscreen and zoom at the left, turns at the bottom and
 * the View, Terrain and Targeting groups in the shared Map flyout.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { readFileSync } from 'fs';
import path from 'path';
import React from 'react';

import type { MapProjectionMode } from '@/types/gameplay';

import type { MapInteractionState } from '../useMapInteraction';

import { BattleSurface } from '../../compactBattle/BattleSurface';
import { desktopControlsLayout, MapControls } from '../HexMapDisplay.controls';
import { LAYER_TOGGLES } from '../HexMapDisplay.layerToggles';

type Surface = React.ContextType<typeof BattleSurface>;

function stubInteraction(mode: MapProjectionMode): MapInteractionState {
  const layerState = Object.fromEntries(
    LAYER_TOGGLES.map((spec) => [
      spec.layerId,
      { id: spec.layerId, visible: false, locked: false, intensity: 1 },
    ]),
  );
  return {
    projectionMode: mode,
    isometricRotationStep: 0,
    layerState,
    setProjectionMode: jest.fn(),
    rotateIsometricLeft: jest.fn(),
    rotateIsometricRight: jest.fn(),
    zoomBy: jest.fn(),
    resetView: jest.fn(),
    showMovementOverlay: false,
    showElevationBadges: false,
    showCoverOverlay: false,
    showFiringArcOverlay: false,
    showLOSOverlay: false,
    setShowMovementOverlay: jest.fn(),
    setShowElevationBadges: jest.fn(),
    setShowCoverOverlay: jest.fn(),
    setShowFiringArcOverlay: jest.fn(),
    setShowLOSOverlay: jest.fn(),
  } as unknown as MapInteractionState;
}

function renderControls({
  surface = null,
  edgeControls = true,
  mode = 'tabletop',
  boardOverridden = false,
  onOuterKeyDown = jest.fn(),
}: {
  readonly surface?: Surface;
  readonly edgeControls?: boolean;
  readonly mode?: MapProjectionMode;
  readonly boardOverridden?: boolean;
  readonly onOuterKeyDown?: jest.Mock;
} = {}) {
  const interaction = stubInteraction(mode);
  const view3d = { pressed: boardOverridden, onToggle: jest.fn() };
  const onToggleDetails = jest.fn();
  render(
    <BattleSurface.Provider value={surface}>
      <div onKeyDown={onOuterKeyDown}>
        <MapControls
          edgeControls={edgeControls}
          interaction={interaction}
          showDetails={false}
          onToggleDetails={onToggleDetails}
          view3dToggle={view3d}
          boardOverridden={boardOverridden}
        />
      </div>
    </BattleSurface.Provider>,
  );
  return { interaction, view3d, onToggleDetails, onOuterKeyDown };
}

const STRIP_ORDER = [
  'map-view-toggle',
  'map-layers-toggle',
  'zoom-in-btn',
  'zoom-out-btn',
] as const;

const VIEW_IDS = [
  'projection-tabletop',
  'projection-toggle',
  'battle-view-3d-toggle',
  'projection-rotate-left',
  'isometric-rotation-heading',
  'projection-rotate-right',
  'reset-view-btn',
] as const;

function stripButtons(): HTMLElement[] {
  const strip = screen.getByRole('group', { name: 'Map view controls' });
  return within(strip).getAllByRole('button');
}

describe('Edge map view controls without a battle surface', () => {
  it('is a four-button strip: View, Layers, Zoom in, Zoom out', () => {
    const { interaction } = renderControls();
    const root = screen.getByTestId('zoom-controls');
    expect(root).toHaveAttribute('data-desktop-controls', 'true');
    expect(root).toHaveAttribute('data-desktop-controls-layout', 'strip');
    expect(root).toHaveClass('strip');
    expect(root).toHaveAttribute('data-map-fit-inset');
    expect(stripButtons().map((b) => b.dataset.testid)).toEqual([
      ...STRIP_ORDER,
    ]);
    for (const id of VIEW_IDS) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByTestId('map-view-toggle')).toHaveAccessibleName('View');
    expect(screen.getByTestId('map-layers-toggle')).toHaveAccessibleName(
      'Layers',
    );
    fireEvent.click(screen.getByTestId('zoom-in-btn'));
    fireEvent.click(screen.getByTestId('zoom-out-btn'));
    expect(interaction.zoomBy).toHaveBeenNthCalledWith(1, 1.2);
    expect(interaction.zoomBy).toHaveBeenNthCalledWith(2, 1 / 1.2);
  });

  it.each([
    [250, 'strip'],
    [212, 'strip'],
    [211, 'row'],
  ] as const)('uses the short hosted map margin at %ipx', (height, layout) => {
    const spy = jest
      .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
      .mockReturnValue(height);
    try {
      render(
        <MapControls
          edgeControls
          interaction={stubInteraction('tabletop')}
          showDetails={false}
          onToggleDetails={jest.fn()}
        />,
      );
      expect(screen.getByTestId('zoom-controls')).toHaveAttribute(
        'data-desktop-controls-layout',
        layout,
      );
      expect(stripButtons().map((b) => b.dataset.testid)).toEqual([
        ...STRIP_ORDER,
      ]);
      const view = screen.getByTestId('map-view-toggle');
      expect(view.title).not.toContain('Orbit');
      fireEvent.click(view);
      expect(screen.getByTestId('projection-rotate-left')).toBeVisible();
      expect(screen.queryByTestId('battle-view-3d-toggle')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it('closes a flyout on an outside pointer press, leaving the next action free to take focus', () => {
    renderControls();
    fireEvent.click(screen.getByTestId('map-view-toggle'));
    fireEvent.pointerDown(screen.getByTestId('reset-view-btn'));
    expect(screen.getByTestId('map-view-options')).toBeVisible();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('map-view-options')).toBeNull();
    expect(screen.getByTestId('map-view-toggle')).not.toHaveFocus();
  });

  it('restores the layer buttons when keyboard focus moves out of View', () => {
    renderControls();
    render(<button type="button">Outside</button>);
    const view = screen.getByTestId('map-view-toggle');
    view.focus();
    fireEvent.click(view);
    act(() => screen.getByTestId('reset-view-btn').focus());
    expect(view).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('overlay-toggles')).not.toBeVisible();
    const outside = screen.getByRole('button', { name: 'Outside' });
    act(() => outside.focus());
    expect(outside).toHaveFocus();
    expect(view).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('overlay-toggles')).toBeVisible();
  });

  it('keeps keyboard focus on a camera control when Orbit swaps the toolbar', () => {
    const interaction = stubInteraction('tabletop');
    function Example() {
      const [orbit, setOrbit] = React.useState(false);
      return (
        <MapControls
          edgeControls
          interaction={interaction}
          showDetails={false}
          onToggleDetails={jest.fn()}
          boardOverridden={orbit}
          view3dToggle={{ pressed: orbit, onToggle: () => setOrbit(!orbit) }}
        />
      );
    }
    render(<Example />);
    fireEvent.click(screen.getByTestId('map-view-toggle'));
    const toggle = screen.getByTestId('battle-view-3d-toggle');
    toggle.focus();
    fireEvent.click(toggle);
    expect(screen.getByTestId('battle-view-3d-toggle')).toHaveFocus();
    const back = screen.getByTestId('orbit-return-tabletop');
    back.focus();
    fireEvent.click(back);
    expect(screen.getByTestId('map-view-toggle')).toHaveFocus();
    expect(screen.queryByTestId('map-view-options')).toBeNull();
  });

  it('restores keyboard focus in both directions inside the Map strip in Orbit', () => {
    const host = render(<div />).container;
    const surface = { map: host, panel: 'map', mapSection: 'View' } as Surface;
    const interaction = stubInteraction('tabletop');
    const controls = (orbit: boolean) => (
      <BattleSurface.Provider value={surface}>
        <MapControls
          interaction={interaction}
          showDetails={false}
          onToggleDetails={jest.fn()}
          view3dToggle={{ pressed: orbit, onToggle: jest.fn() }}
          boardOverridden={orbit}
        />
      </BattleSurface.Provider>
    );
    const { rerender } = render(controls(false));
    const toggle = () => within(host).getByTestId('battle-view-3d-toggle');
    toggle().focus();
    rerender(controls(true));
    expect(toggle()).toHaveFocus();
    within(host).getByTestId('orbit-return-tabletop').focus();
    rerender(controls(false));
    expect(within(host).getByTestId('projection-tabletop')).toHaveFocus();
  });

  it('shows the camera heading on the closed View toggle', () => {
    renderControls();
    const view = screen.getByTestId('map-view-toggle');
    expect(view).toHaveAttribute('data-view-heading-degrees', '0');
    expect(view.getAttribute('title')).toContain('heading 0');
    document.body.innerHTML = '';
    renderControls({ mode: 'topDown' });
    expect(screen.getByTestId('map-view-toggle')).not.toHaveAttribute(
      'data-view-heading-degrees',
    );
  });

  it('opens the views, camera turns and reset from View, outside the fit inset', () => {
    const { interaction, view3d } = renderControls();
    const toggle = screen.getByTestId('map-view-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByRole('group', { name: 'View options' });
    expect(toggle).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveClass('flyout');
    expect(panel.closest('[data-map-fit-inset]')).toBeNull();
    for (const id of VIEW_IDS) {
      expect(within(panel).getByTestId(id)).toBeInTheDocument();
    }
    expect(
      within(panel).getByTestId('projection-tabletop'),
    ).toHaveAccessibleName('Tabletop');

    fireEvent.click(within(panel).getByTestId('projection-tabletop'));
    expect(interaction.setProjectionMode).toHaveBeenCalledWith('tabletop');
    fireEvent.click(within(panel).getByTestId('battle-view-3d-toggle'));
    expect(view3d.onToggle).toHaveBeenCalledTimes(1);
    fireEvent.click(within(panel).getByTestId('projection-rotate-left'));
    expect(interaction.rotateIsometricLeft).toHaveBeenCalledTimes(1);
    fireEvent.click(within(panel).getByTestId('projection-rotate-right'));
    expect(interaction.rotateIsometricRight).toHaveBeenCalledTimes(1);
    fireEvent.click(within(panel).getByTestId('reset-view-btn'));
    expect(interaction.resetView).toHaveBeenCalledTimes(1);
  });

  it('omits camera turns from View where the camera cannot turn', () => {
    renderControls({ mode: 'topDown' });
    fireEvent.click(screen.getByTestId('map-view-toggle'));
    const panel = screen.getByRole('group', { name: 'View options' });
    expect(within(panel).queryByTestId('projection-rotate-left')).toBeNull();
    expect(within(panel).getByTestId('reset-view-btn')).toBeInTheDocument();
  });

  it('exposes independent icon buttons, with a way to stow the group', () => {
    const { interaction, onToggleDetails } = renderControls();
    const toggle = screen.getByTestId('map-layers-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByRole('group', { name: 'Map layers' });
    expect(toggle).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveAttribute('data-map-fit-inset');
    for (const spec of LAYER_TOGGLES) {
      const button = within(panel).getByTestId(spec.testId);
      expect(button).toHaveAccessibleName(spec.name);
      expect(button).toHaveTextContent(/^$/);
      expect(button.querySelector('svg')).not.toBeNull();
      expect(button).toHaveAttribute(
        'aria-pressed',
        String(spec.visible(interaction)),
      );
    }
    fireEvent.click(within(panel).getByTestId('overlay-toggle-movement'));
    expect(interaction.setShowMovementOverlay).toHaveBeenCalledTimes(1);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('overlay-toggle-movement')).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByTestId('overlay-toggle-movement')).toBeVisible();
    expect(interaction.setShowMovementOverlay).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('map-view-toggle'));
    fireEvent.click(screen.getByTestId('tabletop-details-toggle'));
    expect(onToggleDetails).toHaveBeenCalledTimes(1);
  });

  it('counts only active available layers while their independent toggles are stowed', () => {
    const interaction = {
      ...stubInteraction('tabletop'),
      showMovementOverlay: true,
      showCoverOverlay: true,
    };
    const active = LAYER_TOGGLES.filter((spec) => spec.visible(interaction));
    expect(active).toHaveLength(2);
    render(
      <MapControls
        edgeControls
        interaction={interaction}
        showDetails={false}
        onToggleDetails={jest.fn()}
      />,
    );
    const toggle = screen.getByTestId('map-layers-toggle');
    expect(screen.queryByTestId('active-layer-count')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAccessibleName('Layers');
    expect(toggle).toHaveAccessibleDescription('2 layers on');
    expect(within(toggle).getByTestId('active-layer-count')).toHaveTextContent(
      '2',
    );
    fireEvent.click(toggle);
    expect(screen.queryByTestId('active-layer-count')).toBeNull();
  });

  it('stows the icon group on Escape from an overlay and returns focus to Layers', () => {
    const { onOuterKeyDown } = renderControls();
    const button = screen.getByTestId('overlay-toggle-cover');
    button.focus();
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(screen.getByTestId('map-layers-toggle')).toHaveFocus();
    expect(screen.queryByTestId('overlay-toggle-cover')).toBeNull();
    expect(onOuterKeyDown).not.toHaveBeenCalled();
  });

  it.each([['map-view-toggle', 'View options', 'reset-view-btn']])(
    'closes %s on Escape, restores focus, and keeps Escape local',
    (toggleId, panelName, innerId) => {
      const { onOuterKeyDown } = renderControls();
      const toggle = screen.getByTestId(toggleId);
      fireEvent.click(toggle);
      const inner = screen.getByTestId(innerId);
      inner.focus();
      fireEvent.keyDown(inner, { key: 'Escape' });
      expect(screen.queryByRole('group', { name: panelName })).toBeNull();
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).toHaveFocus();
      expect(onOuterKeyDown).not.toHaveBeenCalled();

      // Closed: Escape reaches the map's own handlers again.
      fireEvent.keyDown(toggle, { key: 'Escape' });
      expect(onOuterKeyDown).toHaveBeenCalledTimes(1);
    },
  );

  it('uses a compact top-right row when the map is too short for the strip', () => {
    const spy = jest
      .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
      .mockReturnValue(200);
    try {
      renderControls();
      const root = screen.getByTestId('zoom-controls');
      expect(root).toHaveAttribute('data-desktop-controls-layout', 'row');
      expect(root).toHaveClass('row');
      expect(stripButtons().map((b) => b.dataset.testid)).toEqual([
        ...STRIP_ORDER,
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it.each([
    [0, 'strip'],
    [559, 'row'],
    [560, 'strip'],
    [900, 'strip'],
  ] as const)('lays out a %ipx map as a %s', (height, layout) => {
    expect(desktopControlsLayout(height)).toBe(layout);
  });

  // Rail cutoff: 72 menu + 44 per layer icon + 128 orders, on an 800px board.
  it.each([
    [5, { objectives: false, sensors: false }],
    [6, { objectives: true, sensors: false }],
    [7, { objectives: true, sensors: true }],
  ] as const)(
    'rails %i layer icons from their height cutoff',
    (count, availability) => {
      const cutoff = 72 + 44 * count + 128;
      const cases = [
        [800, cutoff - 1, 'row'],
        [800, cutoff, 'rail'],
        [799, cutoff, 'row'],
      ] as const;
      for (const [width, height, layerLayout] of cases) {
        const spy = jest
          .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
          .mockReturnValue(height);
        try {
          const base = stubInteraction('tabletop');
          const interaction = {
            ...base,
            viewportSize: { width, height },
            layerState: {
              ...base.layerState,
              objectives: {
                id: 'objectives',
                visible: false,
                locked: false,
                intensity: 1,
              },
              sensors: {
                id: 'sensors',
                visible: false,
                locked: false,
                intensity: 1,
              },
            },
          } as unknown as MapInteractionState;
          render(
            <MapControls
              edgeControls
              interaction={interaction}
              showDetails={false}
              onToggleDetails={jest.fn()}
              layerAvailability={availability}
            />,
          );
          const group = screen.getByRole('group', { name: 'Map layers' });
          expect(within(group).getAllByRole('button')).toHaveLength(count);
          expect(group).toHaveAttribute('data-layer-layout', layerLayout);
          // The camera keeps its own height-based orientation either way.
          expect(group).toHaveAttribute(
            'data-camera-layout',
            desktopControlsLayout(height, false),
          );
          expect(screen.getByTestId('zoom-controls')).toHaveAttribute(
            'data-desktop-controls-layout',
            desktopControlsLayout(height, false),
          );
        } finally {
          spy.mockRestore();
          cleanup();
        }
      }
    },
  );

  it('keeps keyboard focus and the stowed preference across changes in solo map width', () => {
    const base = stubInteraction('tabletop');
    const board = (width: number) => (
      <div>
        <MapControls
          interaction={{ ...base, viewportSize: { width, height: 650 } }}
          edgeControls="wide"
          showDetails={false}
          onToggleDetails={jest.fn()}
        />
        <button type="button">Orders</button>
      </div>
    );
    const { rerender } = render(board(900));
    const cover = () => screen.getByRole('button', { name: 'Cover' });
    cover().focus();
    rerender(board(740));
    expect(cover()).toHaveFocus();
    rerender(board(900));
    expect(cover()).toHaveFocus();
    fireEvent.keyDown(cover(), { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Layers' })).toHaveFocus();
    screen.getByRole('button', { name: 'Orders' }).focus();
    rerender(board(740));
    expect(cover()).toBeVisible();
    rerender(board(900));
    expect(screen.getByRole('button', { name: 'Orders' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Layers' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('button', { name: 'Cover' })).toBeNull();
  });

  it('hands focus to Map when a compact rail stops fitting and offers its preference only when it fits', () => {
    const base = stubInteraction('tabletop');
    const panel = render(<div />).container;
    const board = (width: number, open = false) => (
      <BattleSurface.Provider
        value={{ map: panel, panel: open ? 'map' : null } as Surface}
      >
        <div>
          <button type="button" data-map-panel-trigger>
            Map controls
          </button>
          <MapControls
            interaction={{ ...base, viewportSize: { width, height: 650 } }}
            showDetails={false}
            onToggleDetails={jest.fn()}
          />
        </div>
      </BattleSurface.Provider>
    );
    const { rerender } = render(board(900, true));
    // Battle layers start stowed in their groups; Map offers the pin.
    fireEvent.click(
      within(panel).getByRole('button', {
        name: 'Show layer buttons on wide maps',
      }),
    );
    rerender(board(900));
    screen.getByRole('button', { name: 'Cover' }).focus();
    rerender(board(740));
    expect(screen.getByRole('button', { name: 'Map controls' })).toHaveFocus();
    rerender(board(900));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cover' }), {
      key: 'Escape',
    });
    rerender(board(740, true));
    expect(
      within(panel).queryByText('Show layer buttons on wide maps'),
    ).toBeNull();
    rerender(board(900, true));
    const restore = within(panel).getByRole('button', {
      name: 'Show layer buttons on wide maps',
    });
    expect(restore).toHaveAttribute('aria-pressed', 'false');
    restore.focus();
    rerender(board(740, true));
    expect(within(panel).getByTestId('projection-tabletop')).toHaveFocus();
  });

  it('pins the stowed rail from a floating Map overlay over the same tablet field', () => {
    const base = stubInteraction('tabletop');
    const map = render(<div />).container;
    const board = (open: boolean) => (
      <BattleSurface.Provider
        value={{ map, panel: open ? 'map' : null } as unknown as Surface}
      >
        <MapControls
          interaction={{ ...base, viewportSize: { width: 900, height: 720 } }}
          showDetails={false}
          onToggleDetails={jest.fn()}
        />
      </BattleSurface.Provider>
    );
    const { rerender } = render(board(false));
    // Stowed layers wait in the (closed) Map host, not on the board.
    expect(document.querySelector('[data-layer-layout="rail"]')).toBeNull();
    rerender(board(true));
    const restore = within(map).getByRole('button', {
      name: 'Show layer buttons on wide maps',
    });
    expect(restore).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(restore);
    expect(restore).toHaveAttribute('aria-pressed', 'true');
    rerender(board(false));
    expect(screen.getByRole('button', { name: 'Cover' })).toBeVisible();
  });

  it('offers Back to Tabletop and the overlay hint in Orbit', () => {
    const { interaction, view3d } = renderControls({ boardOverridden: true });
    const root = screen.getByTestId('zoom-controls');
    expect(root).toHaveAttribute('data-board-overridden', 'true');
    expect(root).toHaveClass('orbitBar');
    expect(screen.getByTestId('battle-view-3d-overlay-hint')).toHaveClass(
      'hint',
    );
    expect(screen.queryByTestId('zoom-in-btn')).toBeNull();
    fireEvent.click(screen.getByTestId('orbit-return-tabletop'));
    expect(interaction.setProjectionMode).toHaveBeenCalledWith('tabletop');
    expect(view3d.onToggle).toHaveBeenCalledTimes(1);
  });

  it('shares the Orbit hint and return button with the floating toolbar', () => {
    renderControls({ boardOverridden: true });
    const desktopHint = screen.getByTestId('battle-view-3d-overlay-hint');
    const desktopReturn = screen.getByTestId('orbit-return-tabletop');
    const desktopTitle = desktopReturn.getAttribute('title');
    const desktopText = [desktopHint.textContent, desktopReturn.textContent];
    document.body.innerHTML = '';
    renderControls({ edgeControls: false, boardOverridden: true });
    expect(screen.getByTestId('orbit-return-tabletop')).toHaveAttribute(
      'title',
      desktopTitle,
    );
    expect([
      screen.getByTestId('battle-view-3d-overlay-hint').textContent,
      screen.getByTestId('orbit-return-tabletop').textContent,
    ]).toEqual(desktopText);
  });

  it.each([
    ['no battle surface', null],
    ['a compact surface', {} as unknown as Surface],
  ])('keeps the toolbar accessible with %s', (_label, surface) => {
    const panel = surface ? render(<div />).container : null;
    renderControls({
      edgeControls: false,
      surface: surface ? { ...surface, map: panel } : null,
    });
    const root = screen.getByTestId('zoom-controls');
    if (panel) expect(panel).toContainElement(root);
    expect(root).not.toHaveAttribute('data-desktop-controls');
    // Battle layers are named by icon; the standard board can name them.
    expect(!!screen.queryByTestId('overlay-labels-toggle')).toBe(!surface);
    expect(screen.getByTestId('overlay-toggle-movement')).toBeInTheDocument();
    expect(screen.queryByTestId('map-layers-toggle')).toBeNull();
  });
});

/**
 * Every PlayableBattle uses the round battle controls whatever its width;
 * `desktop` stays a physical size flag and never brings back the edge strip.
 */
describe('PlayableBattle map controls at every width', () => {
  const fullscreen = {
    supported: true,
    active: false,
    toggle: jest.fn(async () => undefined),
    exit: jest.fn(async () => undefined),
  };
  function battle(
    desktop: boolean,
    extra: Partial<NonNullable<Surface>> = {},
  ): Surface {
    return {
      desktop,
      panel: null,
      fullscreen,
      ...extra,
    } as unknown as Surface;
  }

  it.each([true, false])(
    'puts fullscreen and zoom at the left and turns at the bottom (desktop %s)',
    (desktop) => {
      const { interaction } = renderControls({
        surface: battle(desktop),
        edgeControls: false,
      });
      expect(
        document.querySelector('[data-desktop-controls]'),
      ).not.toBeInTheDocument();
      expect(screen.queryByTestId('map-view-toggle')).toBeNull();
      const lens = screen.getByTestId('compact-lens');
      expect(lens).toHaveAttribute('aria-label', 'Camera');
      expect(lens).toHaveClass('lens');
      expect(
        within(lens).getByRole('button', { name: 'Enter fullscreen' }),
      ).toBeInTheDocument();
      fireEvent.click(within(lens).getByTestId('zoom-in-btn'));
      fireEvent.click(within(lens).getByTestId('reset-view-btn'));
      expect(interaction.zoomBy).toHaveBeenCalledWith(1.2);
      expect(interaction.resetView).toHaveBeenCalledTimes(1);
      const spin = screen
        .getByTestId('projection-rotate-left')
        .closest('[data-map-toolbar]');
      expect(spin).toHaveClass('spin');
      fireEvent.click(screen.getByTestId('projection-rotate-right'));
      expect(interaction.rotateIsometricRight).toHaveBeenCalledTimes(1);
      // One owner per camera action: no second zoom or turn anywhere.
      expect(screen.getAllByTestId('zoom-in-btn')).toHaveLength(1);
      expect(screen.getAllByTestId('projection-rotate-left')).toHaveLength(1);
      // Layers wait in their groups; nothing else sits on the board.
      expect(screen.queryByTestId('overlay-toggle-cover')).toBeNull();
    },
  );

  it.each([true, false])(
    'opens View, Terrain and Targeting in the shared Map flyout (desktop %s)',
    (desktop) => {
      const map = render(<div />).container;
      const surfaceFor = (mapSection: 'View' | 'Terrain' | 'Targeting') =>
        battle(desktop, { panel: 'map', map, mapSection });
      const interaction = stubInteraction('tabletop');
      const view3d = { pressed: false, onToggle: jest.fn() };
      const controls = (section: 'View' | 'Terrain' | 'Targeting') => (
        <BattleSurface.Provider value={surfaceFor(section)}>
          <MapControls
            interaction={interaction}
            showDetails={false}
            onToggleDetails={jest.fn()}
            view3dToggle={view3d}
          />
        </BattleSurface.Provider>
      );
      const { rerender } = render(controls('View'));
      const visible = (id: string) => {
        const button = within(map).queryByTestId(id);
        return !!button && !button.closest('[hidden]');
      };
      // View keeps the projections and the global 3D view reachable.
      expect(visible('projection-tabletop')).toBe(true);
      expect(visible('projection-toggle')).toBe(true);
      expect(visible('battle-view-3d-toggle')).toBe(true);
      expect(visible('overlay-toggle-cover')).toBe(false);
      fireEvent.click(within(map).getByTestId('battle-view-3d-toggle'));
      expect(view3d.onToggle).toHaveBeenCalledTimes(1);

      rerender(controls('Terrain'));
      expect(visible('projection-tabletop')).toBe(false);
      for (const id of [
        'overlay-toggle-movement',
        'overlay-toggle-elevation',
        'overlay-toggle-cover',
      ])
        expect(visible(id)).toBe(true);
      expect(visible('overlay-toggle-arcs')).toBe(false);

      rerender(controls('Targeting'));
      expect(visible('overlay-toggle-arcs')).toBe(true);
      expect(visible('overlay-toggle-los')).toBe(true);
      expect(visible('overlay-toggle-cover')).toBe(false);
      fireEvent.click(within(map).getByTestId('overlay-toggle-los'));
      expect(interaction.setShowLOSOverlay).toHaveBeenCalledTimes(1);
      // The flyout never repeats the camera, and names stay icon-only.
      expect(within(map).queryByTestId('zoom-in-btn')).toBeNull();
      expect(within(map).queryByTestId('overlay-labels-toggle')).toBeNull();
      expect(screen.getAllByTestId('zoom-in-btn')).toHaveLength(1);
    },
  );

  it('keeps fullscreen and the way back to Tabletop in Orbit on a full desktop', () => {
    const map = render(<div />).container;
    renderControls({
      surface: battle(true, { panel: 'map', map, mapSection: 'View' }),
      edgeControls: false,
      boardOverridden: true,
    });
    expect(
      within(screen.getByTestId('compact-lens')).getByRole('button', {
        name: 'Enter fullscreen',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('zoom-in-btn')).toBeNull();
    expect(screen.queryByTestId('projection-rotate-left')).toBeNull();
    expect(
      within(map).getByTestId('battle-view-3d-toggle'),
    ).toBeInTheDocument();
  });

  it('ignores a host edge-strip request inside a battle', () => {
    renderControls({ surface: battle(true), edgeControls: true });
    expect(screen.queryByTestId('map-view-toggle')).toBeNull();
    expect(screen.getByTestId('compact-lens')).toBeInTheDocument();
  });

  it('lets a wide desktop battle pin the layer rail from Map, once only', () => {
    const map = render(<div />).container;
    const base = stubInteraction('tabletop');
    const board = (open: boolean) => (
      <BattleSurface.Provider
        value={battle(true, {
          panel: open ? 'map' : null,
          map,
          mapSection: 'Terrain',
        })}
      >
        <MapControls
          interaction={{ ...base, viewportSize: { width: 1400, height: 900 } }}
          showDetails={false}
          onToggleDetails={jest.fn()}
        />
      </BattleSurface.Provider>
    );
    const { rerender } = render(board(false));
    // Stowed layers wait in the (closed) Map host, not on the board.
    expect(document.querySelector('[data-layer-layout="rail"]')).toBeNull();
    expect(map).toContainElement(screen.getByTestId('overlay-toggle-cover'));
    rerender(board(true));
    fireEvent.click(within(map).getByTestId('map-layers-toggle'));
    rerender(board(false));
    expect(screen.getAllByTestId('overlay-toggle-cover')).toHaveLength(1);
    expect(screen.getByRole('group', { name: 'Map layers' })).toHaveAttribute(
      'data-layer-layout',
      'rail',
    );
  });
});

/**
 * jsdom does not lay out, so the desktop sizes are read from the module's
 * own rules: a 48px strip of 44px targets on a translucent surface, flyouts
 * that open leftwards in a scrolling region, and a 48px compact row.
 */
describe('Desktop map view control sizes', () => {
  const css = readFileSync(
    path.join(__dirname, '..', 'HexMapDisplay.desktopControls.module.css'),
    'utf8',
  );
  function rule(selector: string): Record<string, string> {
    const escaped = selector
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/ /g, '\\s+');
    const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(
      css.replace(/\/\*[\s\S]*?\*\//g, ''),
    );
    if (!match) throw new Error(`no rule for ${selector}`);
    return Object.fromEntries(
      match[1]
        .split(';')
        .map((part) => part.split(':').map((s) => s.trim()))
        .filter(([key, value]) => key && value)
        .map(([key, ...rest]) => [key, rest.join(':')]),
    );
  }

  it('is a 44-48px strip of 44px targets', () => {
    const strip = rule('.strip');
    const width = Number.parseInt(strip.width, 10);
    expect(width).toBeGreaterThanOrEqual(44);
    expect(width).toBeLessThanOrEqual(48);
    expect(strip['flex-direction']).toBe('column');
    const button = rule('.strip button');
    expect(button.width).toBe('44px');
    expect(button.height).toBe('44px');
    expect(button['min-height']).toBe('44px');
    expect(button['min-width']).toBe('44px');
    expect(rule('.flyout button')['min-height']).toBe('44px');
  });

  it('sits on a translucent surface that brightens on hover', () => {
    const strip = rule('.strip');
    expect(strip.background).toBe(
      'color-mix(in srgb, var(--tactical-surface) 56%, transparent)',
    );
    expect(strip['backdrop-filter']).toMatch(/^blur\([1-4]px\)$/);
    expect(rule('.strip:hover,\n.strip:focus-within').background).toMatch(
      /var\(--tactical-surface\) (7|8|9)\d%/,
    );
    // Resting buttons carry no fill of their own.
    expect(rule('.strip button').background).toBe('transparent');
  });

  it('opens flyouts leftwards in a scrolling region above the controls', () => {
    const flyout = rule('.flyout');
    expect(flyout.position).toBe('absolute');
    expect(flyout.right).toMatch(/^calc\(100% \+ \d+px\)$/);
    expect(flyout['overflow-y']).toBe('auto');
    expect(flyout['max-height']).toContain('var(--map-controls-room');
    expect(Number(rule('.cluster')['z-index'])).toBeGreaterThan(10);
  });

  it('lays the compact row out as one 48px row', () => {
    const row = rule('.row');
    expect(row['flex-direction']).toBe('row');
    expect(row.height).toBe('48px');
    expect(row.width).toBe('auto');
    expect(rule('.row ~ .flyout').top).toMatch(/^calc\(100% \+ \d+px\)$/);
  });

  it('names the view choices inside the View flyout', () => {
    const tabletopName = rule(
      ".flyout [data-testid='projection-tabletop'] > span",
    );
    expect(tabletopName.position).toBe('static');
    expect(tabletopName.clip).toBe('auto');
    expect(
      rule(
        ".flyout [data-testid='projection-toggle'][data-map-projection-target-mode='isometric2d']::after",
      ).content,
    ).toBe("'2.5D'");
    expect(
      rule(
        ".flyout [data-testid='projection-toggle'][data-map-projection-target-mode='topDown']::after",
      ).content,
    ).toBe("'2D'");
  });
});
