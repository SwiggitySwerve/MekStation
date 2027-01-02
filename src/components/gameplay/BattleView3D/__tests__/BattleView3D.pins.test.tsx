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
import type { MapPick } from '../../HexMapDisplay/useMapMenuTrigger';

import { makeToken } from '../../HexMapDisplay/__tests__/mapFixtures.test-helpers';
import { EDGE_LINE } from '../../HexMapDisplay/HexMapDisplay.boardSurroundLand';
import { MapPinsContext } from '../../HexMapDisplay/MapPins';
import { orbitMapBounds } from '../../overlays/orbitMapBounds';
import { CLIMATE_SKY } from '../../terrain/climateSky';
import { LAND_MESH_NAME } from '../BattleView3D.beyond';
import { LEVEL_HEIGHT, hexToWorld } from '../battleView3d.model';
import BattleView3DScene from '../BattleView3D.scene';

const mockDrawn: {
  scene: THREE.Scene | null;
  pictures: number;
  stencil?: boolean;
} = {
  scene: null,
  pictures: 0,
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
      mockDrawn.pictures++;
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
  const backdrop = mockDrawn.scene!.getObjectByName(
    'battle-view-3d-sky',
  ) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  // The muted olive surround of the normal board, never the navy void.
  const [red, green, blue] = backdrop.material.uniforms.beyondHaze.value;
  expect(green).toBeGreaterThan(blue);
  expect(red).toBeGreaterThan(blue);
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

describe('the land past the edge', () => {
  const land = () => mockDrawn.scene?.getObjectByName(LAND_MESH_NAME);
  const skyMaterial = () =>
    (mockDrawn.scene!.getObjectByName('battle-view-3d-sky') as THREE.Mesh)
      .material as THREE.ShaderMaterial;
  const landMaterial = () =>
    (land() as THREE.Mesh).material as THREE.ShaderMaterial;
  const openScene = async (
    props: Partial<React.ComponentProps<typeof BattleView3DScene>> = {},
  ) => {
    const pick = React.createRef<MapPick>();
    const onHexClick = jest.fn();
    const scene = (more: typeof props = {}) => (
      <BattleView3DScene
        radius={2}
        hexTerrain={[hill, lake]}
        tokens={[]}
        headingStep={0}
        reducedMotion
        onHeadingChange={jest.fn()}
        onFrame={jest.fn()}
        onContextLost={jest.fn()}
        onHexClick={onHexClick}
        pickRef={pick}
        {...props}
        {...more}
      />
    );
    const view3d = render(scene());
    await waitFor(() => expect(land()).toBeDefined());
    const canvas = view3d.container.querySelector('canvas')!;
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 800, height: 600 }) as DOMRect;
    await waitFor(() => expect(pick.current?.(400, 300)).toBeTruthy());
    return {
      ...view3d,
      canvas,
      onHexClick,
      pick: pick.current!,
      change: (more: typeof props) => act(() => view3d.rerender(scene(more))),
    };
  };

  /** Every 25 pixels of the canvas. */
  const places = Array.from({ length: 31 }, (_, i) => 25 + i * 25).flatMap(
    (x) => Array.from({ length: 23 }, (_, i) => [x, 25 + i * 25] as const),
  );
  const send = (
    canvas: HTMLCanvasElement,
    [x, y]: readonly [number, number],
    ...types: readonly string[]
  ) => {
    for (const type of types) {
      const event = new MouseEvent(type, { bubbles: true });
      Object.defineProperties(event, {
        offsetX: { value: x },
        offsetY: { value: y },
      });
      fireEvent(canvas, event);
    }
  };
  const CLICK = ['pointerdown', 'pointerup', 'click'];

  it('takes no click and no hover, though hexes lie hidden behind it', async () => {
    const onHexHover = jest.fn();
    const { canvas, onHexClick, pick } = await openScene({ onHexHover });
    const off = places.filter(([x, y]) => !pick(x, y));
    const on = places.filter(([x, y]) => pick(x, y));
    expect(on.length).toBeGreaterThan(50);
    expect(off.length).toBeGreaterThan(100);
    send(canvas, on[0], ...CLICK);
    expect(onHexClick).toHaveBeenCalledTimes(1);
    for (const place of off) send(canvas, place, ...CLICK);
    expect(onHexClick).toHaveBeenCalledTimes(1);

    send(canvas, on[0], 'pointermove');
    expect(onHexHover).toHaveBeenLastCalledWith(pick(...on[0])!.hex);
    for (const place of off) {
      send(canvas, place, 'pointermove');
      expect(onHexHover).toHaveBeenLastCalledWith(null);
    }
  });

  it('is never taken for a unit', async () => {
    // As many units as the land has hexes round the board, all on one hex.
    const tokens = Array.from({ length: 42 }, (_, i) =>
      makeToken({ unitId: `unit-${i}`, position: { q: 0, r: 0 } }),
    );
    const { pick } = await openScene({ tokens });
    const units = places.filter(([x, y]) => pick(x, y)?.unitId);
    expect(units.length).toBeGreaterThan(0);
    for (const [x, y] of units) {
      expect(Math.abs(x - 400)).toBeLessThan(130);
      expect(Math.abs(y - 300)).toBeLessThan(150);
    }
  });

  it('draws in few calls, without shadows, and only its ground is there for the pointer', async () => {
    await openScene();
    const group = land()!.parent!;
    const rays = new THREE.Raycaster(
      new THREE.Vector3(8, 30, 0),
      new THREE.Vector3(0, -1, 0),
    );
    group.updateWorldMatrix(true, true);
    const hit = rays.intersectObject(group, true);
    expect(new Set(hit.map(({ object }) => object.name))).toEqual(
      new Set([LAND_MESH_NAME]),
    );
    let drawnMeshes = 0;
    group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      drawnMeshes++;
      expect([object.castShadow, object.receiveShadow]).toEqual([false, false]);
    });
    expect(drawnMeshes).toBeLessThan(16);
  });

  it('draws the line where play ends, and gives everything back', async () => {
    const { unmount } = await openScene();
    const lines: THREE.Mesh[] = [];
    land()!.parent!.traverse((object) => {
      if (object.name === 'battle-view-3d-edge' && object instanceof THREE.Mesh)
        lines.push(object);
    });
    expect(
      lines.map(({ material }) => {
        const { color, linewidth } = material as unknown as {
          color: THREE.Color;
          linewidth: number;
        };
        return { colour: `#${color.getHexString()}`, width: linewidth };
      }),
    ).toEqual(EDGE_LINE);
    const ground = (land() as THREE.InstancedMesh)
      .material as THREE.ShaderMaterial;
    const freed = jest.fn();
    for (const held of [
      ground,
      ground.uniforms.groundMap.value as THREE.Texture,
      ...lines.flatMap(({ geometry, material }) => [
        geometry,
        material as THREE.Material,
      ]),
    ])
      (held as THREE.EventDispatcher<{ dispose: object }>).addEventListener(
        'dispose',
        () => freed(held),
      );
    unmount();
    // One geometry serves both lines.
    await waitFor(() =>
      expect(new Set(freed.mock.calls.map(([held]) => held)).size).toBe(5),
    );
  });

  it('fades into the ground and the sky behind it', async () => {
    await openScene();
    const sky = skyMaterial().uniforms;
    const ground = landMaterial().uniforms;
    expect(ground.beyondHaze.value).toEqual(sky.beyondHaze.value);
    // One uniform for both, so that they turn with the camera together.
    expect(ground.horizonRows).toBe(sky.horizonRows);
    expect(ground.horizonColour).toBe(sky.horizonColour);
  });

  it('takes the colours of a new sky and stays where it is', async () => {
    const { change } = await openScene();
    const places = () =>
      Array.from((land() as THREE.InstancedMesh).instanceMatrix.array);
    const before = places();
    const material = landMaterial();
    const colours = () =>
      ['horizonColour', 'skyMiddle', 'skyTop'].map(
        (name) =>
          `#${new THREE.Color()
            .setFromVector3(landMaterial().uniforms[name].value)
            .getHexString(THREE.LinearSRGBColorSpace)}`,
      );
    for (const sky of [CLIMATE_SKY.airless, CLIMATE_SKY.desert]) {
      await change({ sky });
      expect(colours()).toEqual([sky.horizon, sky.middle, sky.top]);
      expect(skyMaterial().uniforms.stars.value).toBe(sky.stars ? 1 : 0);
      expect(places()).toEqual(before);
      // The ground is not painted again for it.
      expect(landMaterial()).toBe(material);
    }
  });

  it('moves the line of the sky with the camera, and then draws no more', async () => {
    const { canvas, unmount } = await openScene();
    const rows = () =>
      (landMaterial().uniforms.horizonRows.value as THREE.Vector2).toArray();
    const before = rows();
    expect(before[0]).toBeLessThan(before[1]);
    for (let i = 0; i < 4; i++) fireEvent.wheel(canvas, { deltaY: 1 });
    await waitFor(() => expect(rows()).not.toEqual(before));

    const wait = (ms: number) =>
      act(() => new Promise((done) => setTimeout(done, ms)));
    await wait(150);
    const pictures = mockDrawn.pictures;
    await wait(250);
    expect(mockDrawn.pictures).toBe(pictures);

    const freed = jest.fn();
    skyMaterial().addEventListener('dispose', freed);
    unmount();
    await waitFor(() => expect(freed).toHaveBeenCalled());
  });
});
