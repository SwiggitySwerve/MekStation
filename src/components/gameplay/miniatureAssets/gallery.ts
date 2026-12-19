import type {
  IMiniatureCredit,
  IMiniaturePack,
  IMiniatureBody,
  IMiniatureAsset,
} from './pack';

/**
 * Stock IDs are exact and already family-qualified by the caller. Never
 * substitute a different tonnage or guess by display name.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import manifest from '../../../../public/miniatures/manifest.json';

const pack: IMiniaturePack = manifest;
const byDesign = new Map<string, IMiniatureBody>();
for (const body of pack.bodies) {
  for (const id of body.variantIds) {
    if (byDesign.has(id))
      throw Error('Duplicate stock miniature assignment ' + id);
    byDesign.set(id, body);
  }
}
export function modelBody(
  designId: string,
  tonnage?: number,
  referenceId?: string,
): IMiniatureBody | undefined {
  const body = byDesign.get(designId);
  if (
    !body ||
    (tonnage !== undefined && tonnage !== body.tonnage) ||
    (referenceId !== undefined && referenceId !== body.referenceId)
  )
    return;
  return body;
}
/** The id of every gallery print, whatever body it belongs to. */
export function galleryPrintIds(): readonly string[] {
  return pack.bodies.flatMap((body) => body.models.map((model) => model.id));
}
export function modelCredit(asset: IMiniatureAsset): IMiniatureCredit {
  return pack.sources[asset.source];
}
