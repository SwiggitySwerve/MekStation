import { render } from '@testing-library/react';
import React from 'react';

import { CameraRig } from '../BattleView3D.camera';

const mockScene = {
  camera: {
    position: { set: jest.fn() },
    lookAt: jest.fn(),
    translateX: jest.fn(),
    translateY: jest.fn(),
  },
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
  const before = mockScene.camera.position.set.mock.calls.at(-1);
  rerender(rig(12));
  mockFrame();
  expect(mockScene.camera.position.set.mock.calls.at(-1)).toEqual(before);
});
