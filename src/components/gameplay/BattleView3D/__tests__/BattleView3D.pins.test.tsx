/**
 * The player's own pins in Orbit, drawn by the real scene in a real
 * react-three canvas. Only the WebGL renderer and the canvas size, neither of
 * which jsdom has, are stand-ins.
 */
import { act, render, waitFor } from '@testing-library/react';
import React from 'react';
import * as THREE from 'three';

import type { IHexTerrain } from '@/types/gameplay';
import type { IFogContact, IFogViewState } from '@/types/gameplay/FogView';

import { TerrainType } from '@/types/gameplay';

import type { IMapPin } from '../../HexMapDisplay/MapPins';

import { MapPinsContext } from '../../HexMapDisplay/MapPins';
import { LEVEL_HEIGHT, hexToWorld } from '../battleView3d.model';
import BattleView3DScene from '../BattleView3D.scene';

const mockDrawn: { scene: THREE.Scene | null } = { scene: null };

jest.mock('three', () => {
  const actual = jest.requireActual<typeof import('three')>('three');
  class Renderer {
    domElement: HTMLCanvasElement;
    shadowMap = {};
    xr = { addEventListener() {}, removeEventListener() {} };
    constructor({ canvas }: { readonly canvas: HTMLCanvasElement }) {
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
) {
  return (
    <MapPinsContext.Provider
      value={{ pins, place: jest.fn(), remove: jest.fn() }}
    >
      <BattleView3DScene
        radius={2}
        hexTerrain={[hill, lake]}
        tokens={[]}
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
