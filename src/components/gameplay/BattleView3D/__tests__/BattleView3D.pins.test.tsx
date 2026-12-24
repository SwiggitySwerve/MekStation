/**
 * The player's own pins in Orbit, drawn by the real scene in a real
 * react-three canvas. Only the WebGL renderer and the canvas size, neither of
 * which jsdom has, are stand-ins.
 */
import { act, render, waitFor } from '@testing-library/react';
import React from 'react';
import * as THREE from 'three';

import type { IHexTerrain } from '@/types/gameplay';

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
const getContext = HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({
    measureText: (text: string) => ({ width: text.length * 20 }),
    strokeText() {},
    fillText: (text: string) => written.push(text),
  })) as unknown as typeof getContext;
});
afterAll(() => {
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

function view(pins: readonly IMapPin[]) {
  return (
    <MapPinsContext.Provider
      value={{ pins, place: jest.fn(), remove: jest.fn() }}
    >
      <BattleView3DScene
        radius={2}
        hexTerrain={[hill, lake]}
        tokens={[]}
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
