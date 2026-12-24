/**
 * Map layer toggles: Objectives and Sensors join the five rules overlays
 * only when the board has that content, each toggles its own layer, and
 * the board draws those layers only while their layer is visible.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IUnitToken, MapLayerId } from '@/types/gameplay';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

import { AppIcon } from '@/components/ui/AppIcon';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import type { MapInteractionState } from '../useMapInteraction';

import { HexMapDisplay } from '../HexMapDisplay';
import {
  availableLayerToggles,
  LAYER_TOGGLES,
  LayerToggle,
} from '../HexMapDisplay.layerToggles';
import { overlayLayerAvailability } from '../HexMapDisplay.optionalLayers';

const mockMapControls = jest.fn<null, [Record<string, unknown>]>(() => null);
jest.mock('../HexMapDisplay.controls', () => ({
  MapControls: (props: Record<string, unknown>) => mockMapControls(props),
}));

const ALL_LAYERS: readonly MapLayerId[] = [
  'movement',
  'elevation',
  'cover',
  'firingArcs',
  'los',
  'objectives',
  'sensors',
];

function stubInteraction(
  visible: Partial<Record<MapLayerId, boolean>> = {},
): MapInteractionState {
  const layerState = Object.fromEntries(
    ALL_LAYERS.map((id) => [
      id,
      { id, visible: visible[id] ?? false, locked: false, intensity: 1 },
    ]),
  );
  return {
    layerState,
    setLayerVisibility: jest.fn(),
    showMovementOverlay: visible.movement ?? false,
    showElevationBadges: visible.elevation ?? false,
    showCoverOverlay: visible.cover ?? false,
    showFiringArcOverlay: visible.firingArcs ?? false,
    showLOSOverlay: visible.los ?? false,
    setShowMovementOverlay: jest.fn(),
  } as unknown as MapInteractionState;
}

const BASE_TEST_IDS = [
  'overlay-toggle-movement',
  'overlay-toggle-elevation',
  'overlay-toggle-cover',
  'overlay-toggle-arcs',
  'overlay-toggle-los',
];

function token(overrides: Partial<IUnitToken>): IUnitToken {
  return {
    unitId: 'unit',
    name: 'Unit',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'UNT',
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

const OBJECTIVE: IObjectiveMarker = {
  id: 'objective-1',
  hexKey: '0,0',
  objectiveType: 'capture',
  owningSide: 'neutral',
  controlSide: 'neutral',
  controlRule: 'sole-occupancy',
  holdTurnsRequired: 3,
  holdProgress: 0,
};

describe('availableLayerToggles', () => {
  it('keeps the five rules overlays when no objective or sensor content exists', () => {
    const interaction = stubInteraction();
    expect(availableLayerToggles(interaction).map((s) => s.testId)).toEqual(
      BASE_TEST_IDS,
    );
    expect(
      availableLayerToggles(interaction, { objectives: false, sensors: false })
        .length,
    ).toBe(5);
  });

  it('adds Objectives and Sensors after the rules overlays only when available', () => {
    const interaction = stubInteraction();
    expect(
      availableLayerToggles(interaction, {
        objectives: true,
        sensors: false,
      }).map((s) => s.testId),
    ).toEqual([...BASE_TEST_IDS, 'overlay-toggle-objectives']);
    expect(
      availableLayerToggles(interaction, {
        objectives: true,
        sensors: true,
      }).map((s) => s.testId),
    ).toEqual([
      ...BASE_TEST_IDS,
      'overlay-toggle-objectives',
      'overlay-toggle-sensors',
    ]);
  });

  it.each([
    ['objectives', 'overlay-toggle-objectives'],
    ['sensors', 'overlay-toggle-sensors'],
  ] as const)(
    'reads and flips the %s layer through setLayerVisibility',
    (layerId, testId) => {
      const interaction = stubInteraction({ [layerId]: true });
      const spec = availableLayerToggles(interaction, {
        objectives: true,
        sensors: true,
      }).find((s) => s.testId === testId)!;
      expect(spec.layerId).toBe(layerId);
      expect(spec.visible(interaction)).toBe(true);
      spec.toggle(interaction);
      const setter = interaction.setLayerVisibility as jest.Mock;
      expect(setter).toHaveBeenCalledWith(layerId, expect.any(Function));
      const flip = setter.mock.calls[0][1] as (v: boolean) => boolean;
      expect(flip(true)).toBe(false);
      expect(flip(false)).toBe(true);
    },
  );
});

describe('LayerToggle', () => {
  it('keeps the short name and exposes projection details as data by default', () => {
    const interaction = stubInteraction();
    render(
      <LayerToggle
        spec={LAYER_TOGGLES[0]}
        interaction={interaction}
        showName={false}
      />,
    );
    const button = screen.getByTestId('overlay-toggle-movement');
    expect(button).toHaveAccessibleName('Movement');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toHaveAttribute(
      'data-map-layer-projection-channel',
      'movement',
    );
    expect(button).toHaveAttribute(
      'data-map-layer-rules-surface',
      'movement-cost',
    );
    expect(button).toHaveAttribute('title', 'Extra terrain MP');
    expect(button).toHaveAccessibleDescription(LAYER_TOGGLES[0].description);
  });

  it('gives every compact icon toggle a short tooltip title and a how-to description', () => {
    const interaction = stubInteraction();
    const specs = availableLayerToggles(interaction, {
      objectives: true,
      sensors: true,
    });
    const titles = new Set<string>();
    for (const spec of specs) {
      const { unmount } = render(
        <LayerToggle spec={spec} interaction={interaction} showName={false} />,
      );
      const button = screen.getByRole('button', { name: spec.name });
      expect(button).toHaveAttribute('data-testid', spec.testId);
      expect(button).toHaveAttribute('title', spec.title);
      expect(spec.title.length).toBeLessThanOrEqual(32);
      expect(spec.title).not.toMatch(/^Toggle /);
      expect(button).toHaveAccessibleDescription(spec.description);
      expect(spec.description.length).toBeLessThanOrEqual(160);
      expect(spec.description).not.toBe(spec.title);
      // Icon-only: nothing readable is painted beside the icon.
      expect(button).not.toHaveTextContent(/\S/);
      titles.add(spec.title);
      unmount();
    }
    expect(titles.size).toBe(specs.length);
  });

  it('says what each rules layer shows and how to use it', () => {
    const byLayer = Object.fromEntries(
      availableLayerToggles(stubInteraction(), {
        objectives: true,
        sensors: true,
      }).map((spec) => [spec.layerId, spec]),
    );
    expect(byLayer.movement.description).toMatch(/to enter/);
    expect(byLayer.movement.description).toMatch(/total MP.*route/i);
    expect(byLayer.elevation.description).toMatch(/climbs and drops/);
    expect(byLayer.elevation.description).toMatch(/zoom in/i);
    expect(byLayer.cover.description).toMatch(
      /three lower edges.*partial cover/i,
    );
    expect(byLayer.cover.description).toMatch(
      /complete hex outline.*full cover/i,
    );
    expect(byLayer.firingArcs.description).toMatch(/selected friendly unit/);
    expect(byLayer.firingArcs.description).toMatch(/range check/);
    expect(byLayer.los.description).toMatch(/yellow/i);
    expect(byLayer.los.description).toMatch(/hover/i);
    expect(byLayer.los.description).toMatch(/tap/);
    expect(byLayer.los.description).toMatch(/blocked/);
  });

  it('gives a compact icon-only toggle a short player-facing name', () => {
    const interaction = stubInteraction({ sensors: true });
    const specs = availableLayerToggles(interaction, {
      objectives: true,
      sensors: true,
    });
    const { rerender } = render(
      <LayerToggle
        spec={specs[4]}
        interaction={interaction}
        showName={false}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Line of sight' }),
    ).toHaveAttribute('aria-pressed', 'false');
    rerender(
      <LayerToggle
        spec={specs[6]}
        interaction={interaction}
        showName={false}
      />,
    );
    const sensors = screen.getByRole('button', { name: 'Sensors' });
    expect(sensors).toHaveAttribute('aria-pressed', 'true');
    expect(sensors).toHaveAttribute('data-map-layer-id', 'sensors');
    fireEvent.click(sensors);
    expect(interaction.setLayerVisibility).toHaveBeenCalledWith(
      'sensors',
      expect.any(Function),
    );
  });

  it('gives every layer a distinct icon drawn at the 20px control size', () => {
    const specs = availableLayerToggles(stubInteraction(), {
      objectives: true,
      sensors: true,
    });
    const markups = specs.map(
      ({ icon }) => render(<AppIcon name={icon} />).container.innerHTML,
    );
    expect(new Set(markups).size).toBe(specs.length);
    for (const markup of markups) {
      expect(markup).toContain('data-icon-size="control"');
      expect(markup).toContain('aria-hidden="true"');
    }
  });
});

describe('overlayLayerAvailability', () => {
  it('offers Objectives only for a map with objective markers', () => {
    expect(overlayLayerAvailability(undefined, []).objectives).toBe(false);
    expect(overlayLayerAvailability({}, []).objectives).toBe(false);
    expect(overlayLayerAvailability({ '0,0': OBJECTIVE }, []).objectives).toBe(
      true,
    );
  });

  it('offers Sensors only for a ring the viewer may see (fails closed for fog)', () => {
    expect(overlayLayerAvailability(undefined, [token({})]).sensors).toBe(
      false,
    );
    expect(
      overlayLayerAvailability(undefined, [token({ sensorRange: 0 })]).sensors,
    ).toBe(false);
    expect(
      overlayLayerAvailability(undefined, [
        token({
          side: GameSide.Opponent,
          fogStatus: 'hidden',
          sensorRange: 4,
        }),
        token({
          side: GameSide.Opponent,
          fogStatus: 'lastKnown',
          sensorRange: 2,
        }),
      ]).sensors,
    ).toBe(false);
    expect(
      overlayLayerAvailability(undefined, [
        token({
          side: GameSide.Opponent,
          fogStatus: 'lastKnown',
          sensorRange: 2,
          lastKnownPosition: { q: 1, r: 0 },
        }),
      ]).sensors,
    ).toBe(true);
    expect(
      overlayLayerAvailability(undefined, [token({ sensorRange: 3 })]).sensors,
    ).toBe(true);
  });
});

describe('HexMapDisplay objective and sensor layers', () => {
  beforeEach(() => mockMapControls.mockClear());

  function lastControlsProps(): Record<string, unknown> {
    const calls = mockMapControls.mock.calls;
    return calls[calls.length - 1][0];
  }

  it('passes layer availability to the map controls', () => {
    render(
      <HexMapDisplay
        radius={3}
        tokens={[token({ sensorRange: 3 })]}
        selectedHex={null}
        objectives={{ '0,0': OBJECTIVE }}
      />,
    );
    expect(lastControlsProps().layerAvailability).toEqual({
      objectives: true,
      sensors: true,
    });
  });

  it('reports no availability for a map without that content', () => {
    render(
      <HexMapDisplay radius={3} tokens={[token({})]} selectedHex={null} />,
    );
    expect(lastControlsProps().layerAvailability).toEqual({
      objectives: false,
      sensors: false,
    });
  });

  it('draws objectives and sensor rings only while their layers are visible', () => {
    render(
      <HexMapDisplay
        radius={3}
        tokens={[token({ unitId: 'scout', sensorRange: 3 })]}
        selectedHex={null}
        objectives={{ '0,0': OBJECTIVE }}
      />,
    );
    expect(screen.getByTestId('objective-markers-layer')).toBeInTheDocument();
    expect(screen.getByTestId('sensor-ring-scout')).toBeInTheDocument();

    const interaction = lastControlsProps().interaction as MapInteractionState;
    act(() => interaction.setLayerVisibility('objectives', false));
    expect(
      screen.queryByTestId('objective-markers-layer'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('sensor-ring-scout')).toBeInTheDocument();

    act(() =>
      (
        lastControlsProps().interaction as MapInteractionState
      ).setLayerVisibility('sensors', false),
    );
    expect(screen.queryByTestId('sensor-ring-scout')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sensor-rings-layer')).not.toBeInTheDocument();
  });
});
