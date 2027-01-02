/** Dims the land past the edge and loses it in the haze, in every material
 * that draws it. The distance and the shade are those of the surround model.
 */
import * as THREE from 'three';

import {
  LAND_DIM,
  LAND_DIRECTIONS,
  LAND_HAZE_BEND,
  LAND_REACH,
  landHaze,
  type ILandBeyond,
} from '../HexMapDisplay/HexMapDisplay.boardSurroundLand';
import { tabletopChannels } from '../tabletop/tabletopColor';
import { ORBIT_FOV } from './battleView3d.model';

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
    varying vec2 vRow;
    float beyondShade(vec2 at) {
      return pow(min(1.0, beyondFar(at) / ${glsl(LAND_REACH)}), ${glsl(LAND_HAZE_BEND)});
    }
  #endif
`;

/** What the land and the sky share, for as long as the view is open. Every
 * frame writes the rows, and a new sky writes its colours. */
export interface IHorizon {
  /** The heights on the screen (-1 to 1) where the ground begins to fade into
   * the sky and where the sky begins. */
  readonly horizonRows: { readonly value: THREE.Vector2 };
  readonly horizonColour: { readonly value: THREE.Vector3 };
  readonly skyMiddle: { readonly value: THREE.Vector3 };
  readonly skyTop: { readonly value: THREE.Vector3 };
}

export const makeHorizon = (): IHorizon => ({
  horizonRows: { value: new THREE.Vector2(2, 3) },
  horizonColour: { value: new THREE.Vector3() },
  skyMiddle: { value: new THREE.Vector3() },
  skyTop: { value: new THREE.Vector3() },
});

/** What lies behind everything at a height on the screen: the lost ground, and
 * the sky over it. The land turns into just this with its distance, so its end
 * shows no shape, and land nearby keeps its own colours on any row. */
export const BACKDROP = `
  uniform vec3 beyondHaze;
  uniform vec2 horizonRows;
  uniform vec3 horizonColour;
  uniform vec3 skyMiddle;
  uniform vec3 skyTop;
  /** Degrees above the line where the sky begins. */
  float aboveHorizon(float row) {
    return (row - horizonRows.y) * ${(ORBIT_FOV / 2).toFixed(1)};
  }
  vec3 backdrop(float row) {
    float above = aboveHorizon(row);
    if (above <= 0.0)
      return mix(beyondHaze, horizonColour,
        smoothstep(horizonRows.x, horizonRows.y, row));
    return mix(
      mix(horizonColour, skyMiddle, 1.0 - exp(-above / 3.5)),
      skyTop, smoothstep(2.0, 24.0, above));
  }
`;

export const BEYOND_FRAGMENT = `
  #ifdef BEYOND
    varying float vBeyond;
    varying vec2 vRow;
    ${BACKDROP}
  #endif
`;

const shadeAt = (distance: number): string => glsl(landHaze(distance));

/** `landTone`, in the colours of the screen as on the Tabletop, with what lies
 * behind it as its haze. Toward the line of the sky land further out is lost
 * sooner, so that the sky begins level; land near the edge never is. */
export const BEYOND_TONE = `
  #ifdef BEYOND
    float row = vRow.x / vRow.y;
    float lost = smoothstep(horizonRows.x, horizonRows.y, row)
      * smoothstep(${shadeAt(2)}, ${shadeAt(14)}, vBeyond);
    gl_FragColor.rgb = mix(backdrop(row), gl_FragColor.rgb * ${glsl(LAND_DIM)},
      (1.0 - vBeyond) * (1.0 - lost));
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
          vBeyond = beyondShade(beyondAt.xz);
          vRow = gl_Position.yw;`,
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
