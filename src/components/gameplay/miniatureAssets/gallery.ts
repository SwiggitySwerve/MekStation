import type {
  IMiniatureCredit,
  IMiniaturePack,
  IMiniatureBody,
  IMiniatureAsset,
} from './pack';

/**
 * Stock IDs are exact and already family-qualified by the caller. Never
 * substitute a different tonnage or guess by display name.
 */
import manifest from '../../../../public/miniatures/manifest.json';

// A JSON import types `licenseCovers` as any string. The recipes allow one.
const pack: IMiniaturePack = {
  ...manifest,
  sources: manifest.sources as IMiniaturePack['sources'],
};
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
/** @spec docs/miniature-weapon-mounts.md
 * A reviewed alternate fits the listed designs. Other versions share the
 * unarmed default. A saved appearance is handled first by stockModel. */
export function automaticModel(
  body: IMiniatureBody,
  designId: string,
): IMiniatureAsset | undefined {
  const preferred = body.models.find((m) => m.id === body.defaultModel);
  if (preferred?.unarmed)
    return (
      body.models.find(
        (m) => m.unarmed && m.automaticFor?.includes(designId),
      ) ?? preferred
    );
  return body.models.find((m) => m.designId === designId) ?? preferred;
}

/** The id of every gallery print, whatever body it belongs to. */
export function galleryPrintIds(): readonly string[] {
  return pack.bodies.flatMap((body) => body.models.map((model) => model.id));
}
export function modelCredit(asset: IMiniatureAsset): IMiniatureCredit {
  return pack.sources[asset.source];
}
