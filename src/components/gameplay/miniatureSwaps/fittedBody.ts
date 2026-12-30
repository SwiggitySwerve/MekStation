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
import { bodySeats, type IWeaponSeat } from './fittings';

export interface IFittedBody {
  readonly designId: string;
  readonly asset: IMiniatureAsset;
  readonly seats: readonly IWeaponSeat[];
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
  const seats = bodySeats(asset.id);
  return seats && { designId, asset, seats };
}
