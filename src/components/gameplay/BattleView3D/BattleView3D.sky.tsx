/** The sky over the land past the edge. The camera looks down so far that the
 * true horizon is seldom in the picture, so the sky begins where the drawn land
 * ends ahead of the viewer, and the ground runs into its lowest colour there.
 */
import { useFrame, useThree } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';

import type { IClimateSky } from '../terrain/climateSky';

import {
  LAND_REACH,
  type ILandBeyond,
} from '../HexMapDisplay/HexMapDisplay.boardSurroundLand';
import { tabletopChannels } from '../tabletop/tabletopColor';
import { ORBIT_FOV } from './battleView3d.model';
import {
  BEYOND_DISTANCE,
  beyondUniforms,
  HORIZON,
  type IHorizon,
} from './beyondMaterial';
import { skyLine } from './skyLine';

const screenColour = (colour: string): number[] =>
  tabletopChannels(colour).map((channel) => channel / 255);

/** Uniforms the land and the sky share, so that they meet in one colour. */
export const horizonOf = (sky: IClimateSky): IHorizon => ({
  horizonRows: { value: new THREE.Vector2(2, 3) },
  horizonColour: { value: screenColour(sky.horizon) },
});

const vertexShader = `
  uniform mat4 fromScreen;
  varying vec2 vScreen;
  varying vec3 vFar;
  void main() {
    vScreen = position.xy;
    vec4 far = fromScreen * vec4(position.xy, 1.0, 1.0);
    vFar = far.xyz / far.w;
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`;

const fragmentShader = `
  uniform vec3 beyondHaze;
  uniform vec3 middle;
  uniform vec3 top;
  uniform float stars;
  uniform float floorY;
  uniform vec3 eye;
  varying vec2 vScreen;
  varying vec3 vFar;
  ${HORIZON}
  ${BEYOND_DISTANCE}

  float hash(vec2 at) {
    return fract(sin(dot(at, vec2(127.1, 311.7))) * 43758.5453);
  }
  float patches(vec2 at) {
    vec2 cell = floor(at);
    vec2 part = smoothstep(0.0, 1.0, fract(at));
    return mix(
      mix(hash(cell), hash(cell + vec2(1, 0)), part.x),
      mix(hash(cell + vec2(0, 1)), hash(cell + vec2(1, 1)), part.x),
      part.y);
  }

  void main() {
    vec3 ray = normalize(vFar - eye);
    // Degrees above the line where the land ends.
    float above = (vScreen.y - horizonRows.y) * ${(ORBIT_FOV / 2).toFixed(1)};
    vec3 colour;
    if (above > 0.0) {
      colour = mix(horizonColour, middle, 1.0 - exp(-above / 3.5));
      colour = mix(colour, top, smoothstep(2.0, 24.0, above));
      if (stars > 0.0) {
        vec2 at = vec2(atan(ray.x, ray.z), asin(ray.y)) * 55.0;
        vec2 cell = floor(at);
        float seed = hash(cell);
        vec2 spot = 0.2 + 0.6 * vec2(hash(cell + 7.0), hash(cell + 19.0));
        float size = 0.03 + 0.05 * hash(cell + 31.0);
        colour += step(0.93, seed) * smoothstep(1.0, 4.0, above)
          * (1.0 - smoothstep(size * 0.4, size, distance(fract(at), spot)))
          * (0.35 + 0.5 * hash(cell + 43.0));
      }
    } else {
      // The land goes on without detail: broad, faint patches of its tone.
      vec2 at = eye.xz + ray.xz * (floorY - eye.y) / min(ray.y, -0.001);
      float tone = patches(at / 17.0) * 0.65 + patches(at / 6.0) * 0.35 - 0.5;
      tone *= smoothstep(0.0, 12.0, beyondFar(at) - ${(LAND_REACH + 7).toFixed(1)});
      colour = underHorizon(beyondHaze * (1.0 + 0.16 * tone), vScreen.y);
    }
    gl_FragColor = vec4(colour, 1.0);
  }
`;

const nowhere = (): void => {};

export function Sky({
  sky,
  beyond,
  landEnds,
  horizon,
}: {
  readonly sky: IClimateSky;
  readonly beyond: ILandBeyond;
  /** The height of the land where it ends, toward each of its directions. */
  readonly landEnds: readonly number[];
  readonly horizon: IHorizon;
}): React.ReactElement {
  const invalidate = useThree((state) => state.invalidate);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          ...beyondUniforms(beyond, horizon),
          middle: { value: screenColour(sky.middle) },
          top: { value: screenColour(sky.top) },
          stars: { value: sky.stars ? 1 : 0 },
          floorY: { value: 0 },
          eye: { value: new THREE.Vector3() },
          fromScreen: { value: new THREE.Matrix4() },
        },
        depthWrite: false,
      }),
    [sky, beyond, horizon],
  );
  useLayoutEffect(() => {
    invalidate();
    return () => material.dispose();
  }, [material, invalidate]);
  useFrame(({ camera }) => {
    camera.updateMatrixWorld();
    const { from, end, floor } = skyLine(camera, beyond.supports, landEnds);
    horizon.horizonRows.value.set(from, end);
    const { uniforms } = material;
    uniforms.floorY.value = floor;
    uniforms.eye.value.copy(camera.position);
    uniforms.fromScreen.value.multiplyMatrices(
      camera.matrixWorld,
      camera.projectionMatrixInverse,
    );
  });
  // Behind everything and after all that is solid, so only the free part is painted.
  return (
    <mesh
      name="battle-view-3d-sky"
      material={material}
      frustumCulled={false}
      renderOrder={1000}
      raycast={nowhere}
    >
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
