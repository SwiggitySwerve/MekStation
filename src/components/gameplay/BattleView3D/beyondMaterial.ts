/** Dims the land past the edge and loses it in the haze, in every material
 * that draws it. The distance and the shade are those of the surround model.
 */
import * as THREE from 'three';

import {
  LAND_DIM,
  LAND_DIRECTIONS,
  LAND_HAZE_BEND,
  LAND_REACH,
  type ILandBeyond,
} from '../HexMapDisplay/HexMapDisplay.boardSurroundLand';
import { tabletopChannels } from '../tabletop/tabletopColor';

const glsl = (value: number): string => value.toFixed(6);

/** `distanceBeyond` over the ground. */
export const BEYOND_DISTANCE = `
  uniform float beyondSupports[${LAND_DIRECTIONS.length}];
  float beyondFar(vec2 at) {
    float far = 0.0;
    ${LAND_DIRECTIONS.map(
      ({ x, y }, i) =>
        `far = max(far, dot(at, vec2(${glsl(x)}, ${glsl(y)})) - beyondSupports[${i}]);`,
    ).join('\n    ')}
    return far;
  }
`;

/** `landHaze`, once for each corner. */
export const BEYOND_VERTEX = `
  #ifdef BEYOND
    ${BEYOND_DISTANCE}
    varying float vBeyond;
    varying vec2 vBeyondAt;
    float beyondShade(vec2 at) {
      vBeyondAt = at;
      return pow(min(1.0, beyondFar(at) / ${glsl(LAND_REACH)}), ${glsl(LAND_HAZE_BEND)});
    }
  #endif
`;

/** What the land and the sky share. `horizonAhead` is the way the camera looks
 * over the ground (x, z), where the fade begins on it and where the land ends. */
export interface IHorizon {
  readonly horizonAhead: { readonly value: THREE.Vector4 };
  readonly horizonColour: { readonly value: readonly number[] };
}

/** Ground toward the end of the land turns into the lowest colour of the sky. */
export const HORIZON = `
  uniform vec4 horizonAhead;
  uniform vec3 horizonColour;
  float horizonShare(vec2 at) {
    return smoothstep(
      horizonAhead.z, horizonAhead.w, dot(at, horizonAhead.xy));
  }
  vec3 underHorizon(vec3 colour, vec2 at) {
    return mix(colour, horizonColour, horizonShare(at));
  }
`;

export const BEYOND_FRAGMENT = `
  #ifdef BEYOND
    uniform vec3 beyondHaze;
    varying float vBeyond;
    varying vec2 vBeyondAt;
    ${HORIZON}
  #endif
`;

/** `landTone`, in the colours of the screen as on the Tabletop. */
export const BEYOND_TONE = `
  #ifdef BEYOND
    // Past the line only the sky shows, without the outline of the last ring.
    if (horizonShare(vBeyondAt) > 0.998) discard;
    gl_FragColor.rgb = underHorizon(
      mix(gl_FragColor.rgb * ${glsl(LAND_DIM)}, beyondHaze, vBeyond),
      vBeyondAt);
  #endif
`;

export const beyondUniforms = (
  { supports, haze }: ILandBeyond,
  horizon: IHorizon,
): Record<string, THREE.IUniform> => ({
  ...horizon,
  beyondSupports: { value: [...supports] },
  beyondHaze: {
    value: tabletopChannels(haze).map((channel) => channel / 255),
  },
});

export type BeyondProps = Required<
  Pick<THREE.Material, 'customProgramCacheKey' | 'onBeforeCompile'>
>;

/** The same for one of three's own materials, as props of its element. */
export function beyondProps(
  beyond: ILandBeyond,
  horizon: IHorizon,
): BeyondProps {
  const uniforms = beyondUniforms(beyond, horizon);
  return {
    customProgramCacheKey: () => 'battle-land-beyond',
    onBeforeCompile: (
      shader: THREE.WebGLProgramParametersWithUniforms,
    ): void => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          'void main() {',
          `#define BEYOND\n${BEYOND_VERTEX}\nvoid main() {`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vec4 beyondAt = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            beyondAt = instanceMatrix * beyondAt;
          #endif
          vBeyond = beyondShade(beyondAt.xz);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          `#define BEYOND\n${BEYOND_FRAGMENT}\nvoid main() {`,
        )
        .replace(
          '#include <colorspace_fragment>',
          `#include <colorspace_fragment>\n${BEYOND_TONE}`,
        );
    },
  };
}
