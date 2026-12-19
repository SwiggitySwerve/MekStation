/**
 * A surface-less host with the real edge controls (a full-window hosted
 * match; PlayableBattle uses the round controls instead): tabletop plates keep
 * clear of a measured control rail. They still do after a viewport resize
 * and after the layer group is stowed, and neither change moves a camera
 * the player panned.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import type { IBattleMiniature } from '../../battleMiniatures/types';
import type { MapInteractionState } from '../useMapInteraction';
import type { ViewportFrame } from '../useMapInteraction.fitInsets';

import { BattleMiniatureContext } from '../../battleMiniatures/BattleMiniatureContext';
import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { rectsOverlap, type ILabelRect } from '../../tabletop/labelLayout';
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../tabletop/mechKitParts';
import { MechPosture } from '../../tabletop/mechMesh';
import { sculptPalette } from '../../tabletop/mechPalette';
import { TabletopLabels } from '../../tabletop/TabletopLabels';
import { HexMapDisplay } from '../HexMapDisplay';
import { tabletopVisibleRect } from '../TabletopContext';
import { createTabletopProjection } from '../tabletopProjection';
import { parseLayerTransform } from './mapViewport.test-helpers';

const RADIUS = 7;
const VIEWPORT = { width: 900, height: 600 };
// A 44x220 rail, 12px in from the map's left edge and 72px down.
const RAIL: ViewportFrame = { x: 12, y: 72, width: 44, height: 220 };
// Where the panned unit's anchor sits: the middle of the rail.
const UNDER_RAIL = { x: RAIL.x + RAIL.width / 2, y: RAIL.y + RAIL.height / 2 };

const UNIT: IUnitToken = {
  unitId: 'atlas',
  name: 'Atlas AS7-D',
  designation: 'AS7-D',
  side: GameSide.Player,
  position: { q: -2, r: 1 },
  facing: Facing.North,
  isSelected: false,
  isValidTarget: false,
  isDestroyed: false,
  unitType: TokenUnitType.Mech,
} as IUnitToken;

const SURFACE: IBattleSurface = {
  desktop: true,
  panel: null,
  hud: null,
  map: null,
  facing: null,
  menu: null,
  commit: null,
  inspect: () => undefined,
  activeId: null,
  focusedId: null,
  movementActor: null,
  canFocus: () => false,
  focusUnit: () => undefined,
};

let sizerBox = { ...VIEWPORT };
let resize: ((box: { width: number; height: number }) => void) | undefined;
const RealResizeObserver = global.ResizeObserver;

beforeEach(() => {
  sizerBox = { ...VIEWPORT };
  resize = undefined;
  const realSvg = SVGElement.prototype.getBoundingClientRect;
  jest
    .spyOn(SVGElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: SVGElement) {
      if (this.getAttribute('data-testid') !== 'map-viewport-sizer') {
        return realSvg.call(this);
      }
      const layer = this.parentElement as HTMLElement;
      const { x, y, scale } = parseLayerTransform(layer.style.transform);
      const width = sizerBox.width * scale;
      const height = sizerBox.height * scale;
      return {
        left: x,
        top: y,
        x,
        y,
        width,
        height,
        right: x + width,
        bottom: y + height,
        toJSON: () => ({}),
      } as DOMRect;
    });
  // Only the layer rail intrudes into this label's placement area.
  const realHtml = HTMLElement.prototype.getBoundingClientRect;
  jest
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('data-testid') !== 'overlay-toggles')
        return realHtml.call(this);
      return {
        left: RAIL.x,
        top: RAIL.y,
        x: RAIL.x,
        y: RAIL.y,
        width: RAIL.width,
        height: RAIL.height,
        right: RAIL.x + RAIL.width,
        bottom: RAIL.y + RAIL.height,
        toJSON: () => ({}),
      } as DOMRect;
    });
  global.ResizeObserver = class {
    constructor(private readonly cb: ResizeObserverCallback) {}
    observe(element: Element): void {
      if (element.getAttribute('data-testid') !== 'map-viewport-sizer') return;
      resize = (box) =>
        this.cb(
          [{ contentRect: box } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        );
    }
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  global.ResizeObserver = RealResizeObserver;
  jest.restoreAllMocks();
});

const ATLAS_ARTIST_PARTS: readonly IMechPart[] = [
  {
    id: 'artist-atlas-hull',
    assetId: 'atlas-r3',
    material: MechPartMaterial.Armor,
    group: MechPartGroup.Upper,
    center: [0, 0, 32],
    size: [28, 16, 64],
    bevel: 1,
  },
];

const ATLAS_MODELS: ReadonlyMap<string, IBattleMiniature> = new Map([
  [
    UNIT.unitId,
    {
      parts: ATLAS_ARTIST_PARTS,
      pose: { headingSteps: 0, twistSteps: 0, posture: MechPosture.Standing },
      palette: sculptPalette(GameSide.Player, false),
    },
  ],
]);

function renderDesktopMap() {
  let interaction: MapInteractionState | null = null;
  render(
    <BattleMiniatureContext.Provider value={ATLAS_MODELS}>
      <HexMapDisplay
        edgeControls
        mapId="desktop-layer-keepout-map"
        defaultFrameKey="move"
        projectionMode="tabletop"
        radius={RADIUS}
        tokens={[UNIT]}
        selectedHex={null}
        onInteractionReady={(next) => {
          interaction = next;
        }}
      />
    </BattleMiniatureContext.Provider>,
  );
  return () => {
    if (!interaction) throw new Error('no interaction');
    // The public callback only publishes controls. Reconstruct the same
    // flat board projection for measuring the plate in screen pixels.
    return {
      ...interaction,
      tabletop: createTabletopProjection(
        [UNIT.position],
        new Map(),
        interaction.isometricRotationStep,
      ),
    };
  };
}

/** Px per world unit, as BoardProjectionProvider derives it. */
function scaleOf(i: MapInteractionState): number {
  const size = i.viewportSize;
  if (!size) throw new Error('viewport not measured');
  return (
    Math.min(size.width / i.viewBox.width, size.height / i.viewBox.height) *
    i.zoom
  );
}

/** The unit's label anchor in px from the map viewport's top-left. */
function anchorInViewport(i: MapInteractionState): { x: number; y: number } {
  const projection = i.tabletop;
  const visible = tabletopVisibleRect(i);
  if (!projection || !visible) throw new Error('no tabletop frame');
  const at = projection.screen(UNIT.position);
  const s = scaleOf(i);
  return { x: (at.x - visible.x) * s, y: (at.y - visible.y) * s };
}

/** The drawn tag in viewport px (anchor + inner translate + plate size). */
function tagRect(root: ParentNode, i: MapInteractionState): ILabelRect {
  const tag = root.querySelector(
    `[data-testid="tabletop-label"][data-unit-id="${UNIT.unitId}"]`,
  );
  if (!tag) throw new Error('no tabletop label');
  const inner = tag.querySelector(':scope > g')!;
  const [x, y] = inner
    .getAttribute('transform')!
    .match(/-?[\d.]+(?:e-?\d+)?/g)!
    .map(Number);
  const plate = inner.querySelector(':scope > rect');
  const size = Number(tag.getAttribute('data-well-size'));
  const anchor = anchorInViewport(i);
  return {
    x: anchor.x + x,
    y: anchor.y + y,
    width: plate ? Number(plate.getAttribute('width')) : size,
    height: plate ? Number(plate.getAttribute('height')) : size,
  };
}

/** The same frame's tag with no control keep-outs: where it would sit. */
function unreservedTagRect(i: MapInteractionState): ILabelRect {
  const view = render(
    <BattleMiniatureContext.Provider value={ATLAS_MODELS}>
      <BattleSurface.Provider value={SURFACE}>
        <svg>
          <TabletopLabels
            tokens={[UNIT]}
            projection={i.tabletop!}
            scale={scaleOf(i)}
            visibleRect={tabletopVisibleRect(i)}
          />
        </svg>
      </BattleSurface.Provider>
    </BattleMiniatureContext.Provider>,
  );
  try {
    return tagRect(view.container, i);
  } finally {
    view.unmount();
  }
}

const sizerViewBox = () =>
  screen.getByTestId('map-viewport-sizer').getAttribute('viewBox');

function expectPlateClearOfRail(i: MapInteractionState): void {
  expect(i.controlInsets).toContainEqual(RAIL);
  // Without the rail reservation the plate would sit under the rail.
  expect(rectsOverlap(unreservedTagRect(i), RAIL)).toBe(true);
  const map = screen.getByTestId('hex-map-container');
  expect(rectsOverlap(tagRect(map, i), RAIL)).toBe(false);
}

describe('desktop tabletop labels and the edge control rail', () => {
  it('keeps the name plate off the rail through a resize and a stow, without moving a panned map', async () => {
    const interaction = renderDesktopMap();
    expect(screen.getByTestId('zoom-controls')).toHaveAttribute(
      'data-desktop-controls',
      'true',
    );

    // Pan by hand so the unit sits under the rail. A pan of 1 moves the
    // board by the fitted px-per-unit at zoom 1.
    const before = interaction();
    const k = scaleOf(before) / before.zoom;
    const anchor = anchorInViewport(before);
    act(() =>
      interaction().panBy(
        (UNDER_RAIL.x - anchor.x) / k,
        (UNDER_RAIL.y - anchor.y) / k,
      ),
    );
    const panned = sizerViewBox();
    const seated = anchorInViewport(interaction());
    expect(seated.x).toBeCloseTo(UNDER_RAIL.x, 0);
    expect(seated.y).toBeCloseTo(UNDER_RAIL.y, 0);
    expectPlateClearOfRail(interaction());

    // Resize the non-binding side so the unit stays beside the rail.
    const { viewBox } = interaction();
    const widthBinds =
      VIEWPORT.width / viewBox.width <= VIEWPORT.height / viewBox.height;
    sizerBox = widthBinds
      ? { width: VIEWPORT.width, height: VIEWPORT.height - 40 }
      : { width: VIEWPORT.width - 40, height: VIEWPORT.height };
    act(() => resize?.(sizerBox));
    expect(interaction().viewportSize).toEqual(sizerBox);
    expect(sizerViewBox()).toBe(panned);
    expectPlateClearOfRail(interaction());

    // Stowing and restoring releases and reclaims the same patch of terrain.
    const layers = screen.getByTestId('map-layers-toggle');
    expect(layers).toHaveAttribute('aria-expanded', 'true');
    await act(async () => {
      fireEvent.click(layers);
    });
    expect(layers).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('overlay-toggles')).toBeNull();
    expect(sizerViewBox()).toBe(panned);
    expect(interaction().controlInsets).not.toContainEqual(RAIL);
    await act(async () => {
      fireEvent.click(layers);
    });
    expectPlateClearOfRail(interaction());
    expect(sizerViewBox()).toBe(panned);
  });
});
