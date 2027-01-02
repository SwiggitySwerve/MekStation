import { render } from '@testing-library/react';
import React from 'react';
import { PerspectiveCamera, Vector3 } from 'three';

import type { IHexCoordinate } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';

import type { IBoardDirections } from '../../HexMapDisplay/projection';
import type { IOrbitCamera } from '../BattleView3D.types';

import { orbitPoint, type IOrbitView } from '../../overlays/orbitProjection';
import { CameraRig } from '../BattleView3D.camera';
import { buildBoard3D, hexToWorld } from '../battleView3d.model';

const mockScene = {
  camera: new PerspectiveCamera(),
  size: { width: 390, height: 844 },
  gl: { domElement: document.createElement('canvas') },
  invalidate: jest.fn(),
};
let mockFrame: () => void;
const plain = buildBoard3D(4, []);
jest.mock('@react-three/fiber', () => ({
  useThree: (select: (scene: typeof mockScene) => unknown) => select(mockScene),
  useFrame: (frame: () => void) => {
    mockFrame = frame;
  },
}));

it('holds a zoomed portrait view when a unit crosses the edge of the formation', () => {
  const cameraRef = React.createRef<IOrbitCamera>();
  const rig = (outerUnit: number) => (
    <CameraRig
      board={plain}
      extent={12}
      phone
      units={[
        { x: 0, z: 0 },
        { x: outerUnit, z: 0 },
      ]}
      headingStep={0}
      reducedMotion
      cameraRef={cameraRef}
      onHeadingChange={jest.fn()}
    />
  );
  const { rerender } = render(rig(3));
  cameraRef.current!.zoomBy(1.2);
  mockFrame();
  const before = mockScene.camera.position.clone();
  rerender(rig(12));
  mockFrame();
  expect(mockScene.camera.position).toEqual(before);
});

it('publishes a clockwise 60° turn to the compass and both facing axes', () => {
  const publish = jest.fn<void, [IBoardDirections]>();
  render(
    <CameraRig
      board={plain}
      extent={12}
      phone
      units={[{ x: 0, z: 0 }]}
      headingStep={1}
      reducedMotion
      onDirections={publish}
      onHeadingChange={jest.fn()}
    />,
  );
  mockFrame();
  expect(publish).toHaveBeenCalledTimes(1);
  const [view] = publish.mock.calls[0];
  expect(view.step).toBeCloseTo(1);
  // North moves up-right and east moves down-right. At 0° and 180° a
  // reversed camera rotation would be indistinguishable.
  const north = view.project({ x: 0, y: -1 });
  const east = view.project({ x: 1, y: 0 });
  expect(north.x).toBeCloseTo(Math.sqrt(3) / 2);
  expect(north.y).toBeLessThan(0);
  expect(east.x).toBeCloseTo(0.5);
  expect(east.y).toBeGreaterThan(0);
});

it.each([
  [0, 20, 0],
  [0, 100, 5],
  [5.5, 20, 5.5],
  [5.5, 100, 4.5],
  [5.5, -100, 0.5],
] as const)(
  'snaps a drag from heading %d by %d pixels to heading %d',
  (from, pixels, to) => {
    const onHeadingChange = jest.fn();
    render(
      <CameraRig
        board={plain}
        extent={12}
        phone
        units={[{ x: 0, z: 0 }]}
        headingStep={from}
        reducedMotion
        onHeadingChange={onHeadingChange}
      />,
    );
    const pointer = (type: string, clientX: number) =>
      new MouseEvent(type, { clientX });
    mockScene.gl.domElement.dispatchEvent(pointer('pointerdown', 0));
    window.dispatchEvent(pointer('pointermove', pixels));
    window.dispatchEvent(pointer('pointerup', pixels));
    expect(onHeadingChange).toHaveBeenLastCalledWith(to);
  },
);

it.each([0, 1, 0.5, 5.5] as const)(
  'tells the marks the heading of a board that rests at %d',
  (heading) => {
    const onView = jest.fn<void, [IOrbitView]>();
    render(
      <CameraRig
        board={plain}
        extent={12}
        phone
        units={[{ x: 0, z: 0 }]}
        headingStep={heading}
        reducedMotion
        onView={onView}
        onHeadingChange={jest.fn()}
      />,
    );
    mockFrame();
    expect(onView.mock.lastCall![0].step).toBeCloseTo(heading);
  },
);

describe('moving the camera over the board', () => {
  const board = buildBoard3D(12, [
    { coordinate: { q: 8, r: 0 }, elevation: 5, features: [] },
  ]);

  function rig(onView?: (view: IOrbitView) => void) {
    const cameraRef = React.createRef<IOrbitCamera>();
    render(
      <CameraRig
        board={board}
        extent={board.extent}
        phone={false}
        units={[]}
        headingStep={0}
        reducedMotion
        cameraRef={cameraRef}
        onView={onView}
        onHeadingChange={jest.fn()}
      />,
    );
    mockFrame();
    return cameraRef.current!;
  }
  /** Where a hex is on the picture of 390 by 844. */
  function seen(hex: IHexCoordinate) {
    mockScene.camera.updateMatrixWorld();
    const { x, z } = hexToWorld(hex);
    const top = board.byKey.get(`${hex.q},${hex.r}`)!.topY;
    const p = new Vector3(x, top, z).project(mockScene.camera);
    return { x: ((1 + p.x) / 2) * 390, y: ((1 - p.y) / 2) * 844 };
  }

  beforeEach(() => {
    mockScene.camera = new PerspectiveCamera(40, 390 / 844, 0.5, 600);
  });

  it('brings a raised hex to the middle of the picture', () => {
    const camera = rig();
    camera.centerOn({ q: 8, r: 0 });
    mockFrame();
    expect(seen({ q: 8, r: 0 }).x).toBeCloseTo(195, 0);
    expect(seen({ q: 8, r: 0 }).y).toBeCloseTo(422, 0);
  });

  it('carries the ground along with the pointer, as far as the edge', () => {
    const camera = rig();
    const before = seen({ q: 0, r: 0 });
    camera.panBy(30, 0);
    mockFrame();
    expect(seen({ q: 0, r: 0 }).x).toBeCloseTo(before.x + 30, 0);
    camera.panBy(0, 20);
    mockFrame();
    expect(seen({ q: 0, r: 0 }).y).toBeGreaterThan(before.y + 10);
    for (let i = 0; i < 50; i++) camera.panBy(-400, 0);
    mockFrame();
    // The board never leaves the picture: its edge stops in the middle.
    expect(seen({ q: 8, r: 0 }).x).toBeGreaterThan(-200);
  });

  it('moves for a hex outside the picture only', () => {
    const camera = rig();
    const near = mockScene.camera.position.clone();
    camera.reveal({ q: 0, r: 0 });
    mockFrame();
    expect(mockScene.camera.position).toEqual(near);
    camera.zoomBy(4);
    mockFrame();
    camera.reveal({ q: 0, r: 11 });
    mockFrame();
    expect(seen({ q: 0, r: 11 }).y).toBeCloseTo(422, 0);
  });

  it('tells the marks of the camera in the frame it moves, and of none else', () => {
    const onView = jest.fn<void, [IOrbitView]>();
    const camera = rig(onView);
    expect(onView).toHaveBeenCalledTimes(1);
    mockFrame();
    expect(onView).toHaveBeenCalledTimes(1);
    camera.centerOn({ q: 8, r: 0 });
    mockFrame();
    expect(onView).toHaveBeenCalledTimes(2);
    const view = onView.mock.calls[1][0];
    const { x, z } = hexToWorld({ q: 8, r: 0 });
    const top = board.byKey.get('8,0')!.topY;
    const middle = orbitPoint(view, x, top, z);
    expect(middle.x).toBeCloseTo(195, 0);
    expect(middle.y).toBeCloseTo(422, 0);
    // A hex reaches from its middle to its corner by one map unit of 40.
    const corner = orbitPoint(view, x + 1, top, z);
    expect(corner.x - middle.x).toBeCloseTo(view.scale * HEX_SIZE, 0);
  });
});
