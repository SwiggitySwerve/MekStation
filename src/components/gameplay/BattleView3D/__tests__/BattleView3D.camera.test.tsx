import { render } from '@testing-library/react';
import React from 'react';
import { PerspectiveCamera } from 'three';

import type { IBoardDirections } from '../../HexMapDisplay/projection';

import { CameraRig } from '../BattleView3D.camera';

const mockScene = {
  camera: new PerspectiveCamera(),
  size: { width: 390, height: 844 },
  gl: { domElement: document.createElement('canvas') },
  invalidate: jest.fn(),
};
let mockFrame: () => void;
jest.mock('@react-three/fiber', () => ({
  useThree: (select: (scene: typeof mockScene) => unknown) => select(mockScene),
  useFrame: (frame: () => void) => {
    mockFrame = frame;
  },
}));

it('holds a zoomed portrait view when a unit crosses the edge of the formation', () => {
  const zoomRef = React.createRef<(factor: number) => void>();
  const rig = (outerUnit: number) => (
    <CameraRig
      extent={12}
      phone
      units={[
        { x: 0, z: 0 },
        { x: outerUnit, z: 0 },
      ]}
      headingStep={0}
      reducedMotion
      zoomRef={zoomRef}
      onHeadingChange={jest.fn()}
    />
  );
  const { rerender } = render(rig(3));
  zoomRef.current!(1.2);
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
