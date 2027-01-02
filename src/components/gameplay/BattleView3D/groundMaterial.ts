/** The paired instanced surfaces share one mipmapped image. Project from
 * instance positions, so an adjacent prism samples the exact same texel
 * along the common edge even when its height differs.
 * @spec docs/features/playing-a-battle.md
 */
import * as THREE from 'three';

import type { ILandBeyond } from '../HexMapDisplay/HexMapDisplay.boardSurroundLand';
import type { IGroundTexture } from './groundTexture';

import {
  BEYOND_FRAGMENT,
  BEYOND_TONE,
  BEYOND_VERTEX,
  beyondUniforms,
  type IHorizon,
} from './beyondMaterial';

const vertexShader = `
  ${BEYOND_VERTEX}
  varying vec3 vPoint;
  varying vec3 vNormal;
  varying float vLip;
  varying vec3 vTint;

  void main() {
    vec4 point = instanceMatrix * vec4(position, 1.0);
    vPoint = point.xyz;
    vNormal = normal;
    vLip = (0.5 - position.y) * instanceMatrix[1].y;
    vTint = vec3(1.);
    #ifdef USE_INSTANCING_COLOR
      vTint = instanceColor;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * point;
    #ifdef BEYOND
      vBeyond = beyondShade(vPoint.xz);
      vRow = gl_Position.yw;
    #endif
  }
`;

const fragmentShader = `
  uniform sampler2D groundMap;
  uniform vec4 bounds;
  uniform float opacity;
  varying vec3 vPoint;
  varying vec3 vNormal;
  varying float vLip;
  varying vec3 vTint;
  ${BEYOND_FRAGMENT}

  void main() {
    vec4 ink = texture2D(groundMap, (vPoint.xz - bounds.xy) * bounds.zw);
    // Transparent gutters have zero RGB. Normalize their filtered coverage
    // along the outside perimeter to avoid a black seam at distance.
    vec3 colour = ink.rgb / max(ink.a, 0.01);
    if (vNormal.y < 0.5 && opacity == 1.0) {
      // Earth strata bend gently along the exposed vertical faces. The
      // uppermost sliver carries the local surface over the cliff edge.
      float course = vPoint.y * 29.0 + 1.35 * sin(vPoint.x * 3.0 + vPoint.z * 2.4);
      float sun = 0.72 + 0.24 * dot(vNormal.xz, vec2(0.83, 0.55));
      float grain = 0.08 * sin(course) + 0.04 * sin(course * 2.7);
      vec3 earth = vec3(0.25, 0.155, 0.086) * (sun + grain);
      colour = mix(colour * sun, earth, smoothstep(0.015, 0.09, vLip));
    }
    colour *= vTint;
    gl_FragColor = vec4(colour, opacity);
    #include <colorspace_fragment>
    ${BEYOND_TONE}
  }
`;

interface IGroundMaterials {
  readonly land: THREE.ShaderMaterial;
  readonly water: THREE.ShaderMaterial;
  readonly map: THREE.DataTexture;
}

export function groundMaterials(
  image: IGroundTexture,
  beyond?: { readonly land: ILandBeyond; readonly horizon: IHorizon },
): IGroundMaterials {
  const { data, width, height, x, z, scale } = image;
  const map = new THREE.DataTexture(data, width, height);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  const bounds = new THREE.Vector4(x, z, scale / width, scale / height);
  const material = (opacity: number) =>
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        groundMap: { value: map },
        bounds: { value: bounds },
        opacity: { value: opacity },
        ...(beyond && beyondUniforms(beyond.land, beyond.horizon)),
      },
      defines: beyond ? { BEYOND: '' } : {},
      transparent: opacity < 1,
      depthWrite: opacity === 1,
    });
  return { land: material(1), water: material(0.68), map };
}
