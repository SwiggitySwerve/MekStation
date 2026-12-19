/**
 * Re-exports of the single-owner browser-safe surface and weapon geometry
 * helpers in `src/components/gameplay/miniatureAssets/`.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
export {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
export {
  LEVELS,
  MountLevel,
  SCULPT_DETAIL,
  sculpt,
  surfaces,
  transform,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
