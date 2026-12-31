/**
 * The one rule for when a body carries its separate weapon models: Automatic
 * shows an unarmed body, and that body has connection points. A choice the
 * player made for the design is shown as it is, so the body chosen without
 * guns stays without guns. The Workshop, the customizer and the battle views
 * all ask here.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureAsset } from '../miniatureAssets/pack';

import { stockModel } from '../miniatureAssets/catalog';
import armedBodies from './armedBodies.json';

/** The bodies with connection points. Only their names are here: the points
 * themselves load with `fitter.ts`. A test compares the lists. */
const ARMED: ReadonlySet<string> = new Set(armedBodies);

export interface IFittedBody {
  readonly designId: string;
  readonly asset: IMiniatureAsset;
}

export function fittedBody(
  designId: string,
  choice?: string,
  tonnage?: number,
  referenceId?: string,
): IFittedBody | undefined {
  // A choice which no longer exists gives the automatic model.
  const asset = stockModel(designId, choice, tonnage, referenceId);
  if (!asset?.unarmed || asset.id === choice) return;
  return ARMED.has(asset.id) ? { designId, asset } : undefined;
}
