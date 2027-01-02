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

/** `distanceBeyond` and `landHaze`, once for each corner. */
export const BEYOND_VERTEX = `
  #ifdef BEYOND
    uniform float beyondSupports[${LAND_DIRECTIONS.length}];
    varying float vBeyond;
    float beyondShade(vec2 at) {
      float far = 0.0;
      ${LAND_DIRECTIONS.map(
        ({ x, y }, i) =>
          `far = max(far, dot(at, vec2(${glsl(x)}, ${glsl(y)})) - beyondSupports[${i}]);`,
      ).join('\n      ')}
      return pow(min(1.0, far / ${glsl(LAND_REACH)}), ${glsl(LAND_HAZE_BEND)});
    }
  #endif
`;

export const BEYOND_FRAGMENT = `
  #ifdef BEYOND
    uniform vec3 beyondHaze;
    varying float vBeyond;
  #endif
`;

/** `landTone`, in the colours of the screen as on the Tabletop. */
export const BEYOND_TONE = `
  #ifdef BEYOND
    gl_FragColor.rgb =
      mix(gl_FragColor.rgb * ${glsl(LAND_DIM)}, beyondHaze, vBeyond);
  #endif
`;

export const beyondUniforms = ({
  supports,
  haze,
}: ILandBeyond): Record<string, THREE.IUniform> => ({
  beyondSupports: { value: [...supports] },
  beyondHaze: {
    value: tabletopChannels(haze).map((channel) => channel / 255),
  },
});

export type BeyondProps = Required<
  Pick<THREE.Material, 'customProgramCacheKey' | 'onBeforeCompile'>
>;

/** The same for one of three's own materials, as props of its element. */
export function beyondProps(beyond: ILandBeyond): BeyondProps {
  const uniforms = beyondUniforms(beyond);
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
