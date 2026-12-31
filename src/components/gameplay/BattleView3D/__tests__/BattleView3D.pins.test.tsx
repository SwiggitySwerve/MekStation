/**
 * The player's own pins in Orbit, drawn by the real scene in a real
 * react-three canvas. Only the WebGL renderer and the canvas size, neither of
 * which jsdom has, are stand-ins.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';
import * as THREE from 'three';

import type { IHexCoordinate, IHexTerrain, IUnitToken } from '@/types/gameplay';
import type { IFogContact, IFogViewState } from '@/types/gameplay/FogView';

import { Facing, TerrainType } from '@/types/gameplay';

import type { IMapPin } from '../../HexMapDisplay/MapPins';

import { makeToken } from '../../HexMapDisplay/__tests__/mapFixtures.test-helpers';
import { MapPinsContext } from '../../HexMapDisplay/MapPins';
import { orbitMapBounds } from '../../overlays/orbitMapBounds';
import { LEVEL_HEIGHT, hexToWorld } from '../battleView3d.model';
import BattleView3DScene from '../BattleView3D.scene';

const mockDrawn: { scene: THREE.Scene | null; stencil?: boolean } = {
  scene: null,
};

jest.mock('three', () => {
  const actual = jest.requireActual<typeof import('three')>('three');
  class Renderer {
    domElement: HTMLCanvasElement;
    capabilities = { maxTextureSize: 4096 };
    shadowMap = {};
    xr = { addEventListener() {}, removeEventListener() {} };
    constructor({
      canvas,
      stencil,
    }: {
      readonly canvas: HTMLCanvasElement;
      readonly stencil?: boolean;
    }) {
      mockDrawn.stencil = stencil;
      this.domElement = canvas;
    }
    render(scene: THREE.Scene) {
      mockDrawn.scene = scene;
    }
    setSize() {}
    setPixelRatio() {}
    dispose() {}
    forceContextLoss() {}
  }
  return { ...actual, WebGLRenderer: Renderer };
});
jest.mock('react-use-measure', () => ({
  __esModule: true,
  default: () => [
    () => {},
    { width: 800, height: 600, top: 0, left: 0, x: 0, y: 0 },
  ],
}));

const written: string[] = [];
const drawn: unknown[] = [];
/** The first stroke of the shared `eye` drawing. */
const EYE_LID = 'M2 12s4-8 10-8 10 8 10 8-4 8-10 8S2 12 2 12Z';
// jsdom has no Path2D.
class Path {
  constructor(readonly d: string) {}
}
const getContext = HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  Object.assign(globalThis, { Path2D: Path });
  HTMLCanvasElement.prototype.getContext = (() => ({
    measureText: (text: string) => ({ width: text.length * 20 }),
    strokeText() {},
    beginPath() {},
    arc() {},
    fill() {},
    roundRect() {},
    setTransform() {},
    stroke: (path?: unknown) => drawn.push(path),
    fillText: (text: string) => written.push(text),
  })) as unknown as typeof getContext;
});
afterAll(() => {
  Reflect.deleteProperty(globalThis, 'Path2D');
  HTMLCanvasElement.prototype.getContext = getContext;
});

const hill: IHexTerrain = {
  coordinate: { q: 1, r: 0 },
  elevation: 3,
  features: [],
};
const lake: IHexTerrain = {
  coordinate: { q: -1, r: 0 },
  elevation: 1,
  features: [{ type: TerrainType.Water, level: 2 }],
};

function view(
  pins: readonly IMapPin[],
  contacts: IFogViewState['contacts'] = {},
  tokens: readonly IUnitToken[] = [],
  firstWaypoint?: IHexCoordinate,
  radius = 2,
) {
  return (
    <MapPinsContext.Provider
      value={{ pins, place: jest.fn(), remove: jest.fn() }}
    >
      <BattleView3DScene
        radius={radius}
        hexTerrain={[hill, lake]}
        tokens={tokens}
        firstWaypoint={firstWaypoint}
        fogView={{ contacts, activeSide: null, activeUnitId: null }}
        headingStep={0}
        reducedMotion
        onHeadingChange={jest.fn()}
        onFrame={jest.fn()}
        onContextLost={jest.fn()}
      />
    </MapPinsContext.Provider>
  );
}

const pin = (q: number, r: number) =>
  mockDrawn.scene?.getObjectByName(`map-pin-${q},${r}`);

it('reserves the first drafted hex in screen space and releases it on Undo', async () => {
  const { container, rerender } = render(view([], {}, [], hill.coordinate));
  const canvas = container.querySelector('canvas')!;
  await waitFor(() => expect(orbitMapBounds.has(canvas)).toBe(true));
  const hillBox = orbitMapBounds.get(canvas)!;
  expect(hillBox.width).toBeGreaterThan(0);
  expect(hillBox.height).toBeGreaterThan(0);
  expect(hillBox.x).toBeGreaterThan(400);
  rerender(view([], {}, [], lake.coordinate));
  await waitFor(() => expect(orbitMapBounds.get(canvas)?.x).toBeLessThan(400));
  rerender(view([]));
  await waitFor(() => expect(orbitMapBounds.has(canvas)).toBe(false));
});

it('drops the draft hex when zoom takes it behind the camera and restores it on zoom out', async () => {
  const { container } = render(view([], {}, [], { q: -1, r: 5 }, 5));
  const canvas = container.querySelector('canvas')!;
  await waitFor(() => expect(orbitMapBounds.has(canvas)).toBe(true));
  // At maximum zoom the W3 hex straddles the camera plane. Combining
  // the coordinates from opposite sides would cover the whole window.
  for (let i = 0; i < 20; i++) fireEvent.wheel(canvas, { deltaY: -1 });
  await waitFor(() => expect(orbitMapBounds.get(canvas)).toBeUndefined());
  for (let i = 0; i < 20; i++) fireEvent.wheel(canvas, { deltaY: 1 });
  await waitFor(() => expect(orbitMapBounds.has(canvas)).toBe(true));
});

it('keeps the facing arrow in the inset name and masks rings at the miniature', async () => {
  const actor = makeToken({
    // At 20px per character the measured SVG plate crosses the left edge
    // unless the scene insets it. No HTML layout is involved.
    name: 'Schrek PPC Carrier',
    isActiveUnit: true,
    isSelected: true,
    facing: Facing.North,
    position: { q: -2, r: 1 },
  });
  const { rerender } = render(view([], {}, [actor]));
  const tag = screen.getByTestId('orbit-unit-name');
  await waitFor(() => expect(tag.style.transform).toContain('translate(12px,'));
  expect(tag.style.visibility).toBe('visible');
  const piece = orbitMapBounds.get(tag);
  expect(piece?.width).toBeGreaterThan(0);
  expect(piece?.height).toBeGreaterThan(0);
  expect(piece?.x).toBeLessThan(400);
  expect(
    within(tag).queryByRole('img', {
      name: /Schrek PPC Carrier.*facing north/i,
    }),
  ).not.toBeNull();
  expect(
    within(tag)
      .getByTestId('tabletop-heading-arrow')
      .closest('g[style]')
      ?.getAttribute('style'),
  ).toContain('rotate(var(--orbit-facing))');
  const direction = tag.style.getPropertyValue('--orbit-facing');
  expect(direction).toMatch(/rad$/);
  expect(mockDrawn.stencil).toBe(true);
  const backdrop = mockDrawn.scene!.background;
  expect(backdrop).toBeInstanceOf(THREE.Color);
  if (backdrop instanceof THREE.Color) {
    // The muted olive surround of the normal board, never the navy void.
    expect(backdrop.g).toBeGreaterThan(backdrop.b);
    expect(backdrop.r).toBeGreaterThan(backdrop.b);
  }
  const meshes = mockDrawn.scene!.getObjectsByProperty('isInstancedMesh', true);
  const ring = meshes.find(
    (mesh) =>
      mesh instanceof THREE.Mesh && mesh.geometry instanceof THREE.RingGeometry,
  );
  const body = meshes.find(
    (mesh) =>
      mesh instanceof THREE.Mesh && mesh.geometry instanceof THREE.BoxGeometry,
  );
  expect(body).toMatchObject({
    material: { stencilWrite: true, stencilZPass: THREE.ReplaceStencilOp },
  });
  expect(ring).toMatchObject({
    material: { stencilWrite: true, stencilFunc: THREE.NotEqualStencilFunc },
  });
  rerender(view([], {}, [{ ...actor, facing: Facing.South }]));
  await waitFor(() => {
    const reversed = tag.style.getPropertyValue('--orbit-facing');
    expect(Math.abs(parseFloat(reversed) - parseFloat(direction))).toBeCloseTo(
      Math.PI,
    );
  });
  rerender(
    view([], {}, [{ ...actor, isSelected: false, isActiveUnit: false }]),
  );
  expect(screen.queryByTestId('orbit-unit-name')).toBeNull();
  expect(
    within(screen.getByTestId('orbit-other-name')).queryByTestId(
      'tabletop-heading-arrow',
    ),
  ).not.toBeNull();
});

it('stands each pin on the ground or water of its hex, with its name', async () => {
  const pins = [
    { hex: hill.coordinate, name: 'Ambush' },
    { hex: lake.coordinate, name: '' },
  ];
  const { rerender } = render(view(pins));
  await waitFor(() => expect(pin(1, 0)).toBeDefined());

  const onHill = hexToWorld(hill.coordinate);
  expect(pin(1, 0)?.position.toArray()).toEqual([
    onHill.x,
    3 * LEVEL_HEIGHT,
    onHill.z,
  ]);
  // Over water the pin stands on the surface, not the bed.
  expect(pin(-1, 0)?.position.y).toBe(1 * LEVEL_HEIGHT);
  expect(written).toEqual(['Ambush']);
  const sprites = (at: THREE.Object3D | undefined) =>
    at?.children.filter((child) => child instanceof THREE.Sprite).length;
  expect([sprites(pin(1, 0)), sprites(pin(-1, 0))]).toEqual([1, 0]);

  // A pin never takes a click meant for the ground under it.
  const down = new THREE.Raycaster(
    new THREE.Vector3(onHill.x, 20, onHill.z),
    new THREE.Vector3(0, -1, 0),
  );
  pin(1, 0)?.updateWorldMatrix(true, true);
  expect(down.intersectObject(pin(1, 0)!, true)).toEqual([]);

  act(() => rerender(view([pins[1]])));
  await waitFor(() => expect(pin(1, 0)).toBeUndefined());
  expect(pin(-1, 0)).toBeDefined();
});

it('marks the hex of a unit the game master showed until it is found', async () => {
  const told: IFogContact = {
    detail: 'contact',
    seen: false,
    turn: 3,
    told: true,
    lastKnown: { position: hill.coordinate, facing: 0 },
  };
  const { told: _, ...found } = told;
  const mark = (unitId: string) =>
    mockDrawn.scene?.getObjectByName(`told-contact-${unitId}`);
  const { rerender } = render(view([], { shown: told, found }));
  await waitFor(() => expect(mark('shown')).toBeDefined());
  expect(mark('found')).toBeUndefined();
  const at = hexToWorld(hill.coordinate);
  const { x, y, z } = mark('shown')!.position;
  expect([x, z]).toEqual([at.x, at.z]);
  expect(y).toBeGreaterThan(3 * LEVEL_HEIGHT);
  // The eye of the flat map's mark is drawn.
  expect(drawn).toContainEqual(expect.objectContaining({ d: EYE_LID }));

  // It never takes a click meant for the unit or the ground under it.
  const down = new THREE.Raycaster(
    new THREE.Vector3(at.x, 20, at.z),
    new THREE.Vector3(0, -1, 0),
  );
  expect(down.intersectObject(mark('shown')!, true)).toEqual([]);

  act(() => rerender(view([], { shown: { ...found, seen: true } })));
  await waitFor(() => expect(mark('shown')).toBeUndefined());
});
