/**
 * The player's own map pins in the 3D battle view (lazy scene chunk only): a
 * stick with a ball on the surface of its hex, and the pin's name above it.
 * The canvas passes `MapPinsContext` through to here. Nothing raycasts, so a
 * click still reaches the ground.
 */

import { useThree } from '@react-three/fiber';
import React, { useContext, useEffect, useMemo } from 'react';
import * as THREE from 'three';

import { MAP_PIN_PAINT } from '@/constants/mapOverlays';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IBoard3D } from './battleView3d.model';

import { MapPinsContext } from '../HexMapDisplay/MapPins';
import { hexToWorld } from './battleView3d.model';

const STICK_HEIGHT = 1.4;
const BALL_HEIGHT = 1.55;
/** World units; a hex is 1 centre to corner. */
const LABEL_HEIGHT = 0.45;
const LABEL_CENTRE = 2.1;
const LABEL_TEXTURE_PX = 64;

const stickGeometry = new THREE.CylinderGeometry(0.05, 0.02, STICK_HEIGHT, 8);
const ballGeometry = new THREE.SphereGeometry(0.24, 16, 12);
const noRaycast = (): null => null;

/** The name in the pin's colours, or null where no 2D canvas can be had. */
function nameTexture(
  name: string,
): { readonly map: THREE.CanvasTexture; readonly aspect: number } | null {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return null;
  const font = 'bold 44px sans-serif';
  context.font = font;
  canvas.width = Math.ceil(context.measureText(name).width) + 16;
  canvas.height = LABEL_TEXTURE_PX;
  // Resizing a canvas resets its drawing state.
  context.font = font;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.lineWidth = 10;
  context.lineJoin = 'round';
  context.strokeStyle = MAP_PIN_PAINT.edge;
  context.strokeText(name, canvas.width / 2, LABEL_TEXTURE_PX / 2);
  context.fillStyle = MAP_PIN_PAINT.fill;
  context.fillText(name, canvas.width / 2, LABEL_TEXTURE_PX / 2);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, aspect: canvas.width / canvas.height };
}

/** Drawn over trees and ridges, so the name stays readable. */
function PinName({
  name,
}: {
  readonly name: string;
}): React.ReactElement | null {
  const label = useMemo(() => nameTexture(name), [name]);
  useEffect(() => () => label?.map.dispose(), [label]);
  return label ? (
    <sprite
      position-y={LABEL_CENTRE}
      scale={[LABEL_HEIGHT * label.aspect, LABEL_HEIGHT, 1]}
      renderOrder={7}
      raycast={noRaycast}
    >
      <spriteMaterial map={label.map} depthTest={false} depthWrite={false} />
    </sprite>
  ) : null;
}

export function MapPinLayer3D({
  board,
}: {
  readonly board: IBoard3D;
}): React.ReactElement | null {
  const pins = useContext(MapPinsContext)?.pins;
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => invalidate(), [pins, board, invalidate]);
  if (!pins?.length) return null;
  return (
    <group name="battle-view-3d-map-pins">
      {pins.map(({ hex, name }) => {
        const key = coordToKey(hex);
        const ground = board.byKey.get(key);
        const { x, z } = hexToWorld(hex);
        return (
          <group
            key={key}
            name={`map-pin-${key}`}
            position={[x, ground?.waterSurfaceY ?? ground?.topY ?? 0, z]}
          >
            <mesh
              geometry={stickGeometry}
              position-y={STICK_HEIGHT / 2}
              raycast={noRaycast}
            >
              <meshBasicMaterial color={MAP_PIN_PAINT.edge} />
            </mesh>
            <mesh
              geometry={ballGeometry}
              position-y={BALL_HEIGHT}
              raycast={noRaycast}
            >
              <meshBasicMaterial color={MAP_PIN_PAINT.fill} />
            </mesh>
            {/* The ball's dark rim: a larger shell seen from inside. */}
            <mesh
              geometry={ballGeometry}
              position-y={BALL_HEIGHT}
              scale={1.2}
              raycast={noRaycast}
            >
              <meshBasicMaterial
                color={MAP_PIN_PAINT.edge}
                side={THREE.BackSide}
              />
            </mesh>
            {name && <PinName name={name} />}
          </group>
        );
      })}
    </group>
  );
}
